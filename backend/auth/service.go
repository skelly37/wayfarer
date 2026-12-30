package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"
	"wayfarer/connection"

	"github.com/jackc/pgx/v5"
)

const (
	authorizeURL = "https://accounts.google.com/o/oauth2/v2/auth"
	tokenURL     = "https://oauth2.googleapis.com/token"

	sessionCookie = "wf_session"
	stateCookie   = "wf_oauth_state"
	returnCookie  = "wf_oauth_return"
	sessionTTL    = 30 * 24 * time.Hour
	refreshSkew   = 60 * time.Second
)

var scopes = []string{
	"openid", "email",
	"https://www.googleapis.com/auth/userinfo.profile",
	"https://www.googleapis.com/auth/user.birthday.read",
	"https://www.googleapis.com/auth/googlehealth.activity_and_fitness.readonly",
	"https://www.googleapis.com/auth/googlehealth.health_metrics_and_measurements.readonly",
	"https://www.googleapis.com/auth/googlehealth.location.readonly",
	"https://www.googleapis.com/auth/googlehealth.sleep.readonly",
}

type tokenResponse struct {
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	ExpiresIn        int    `json:"expires_in"`
	Scope            string `json:"scope"`
	IDToken          string `json:"id_token"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

type idClaims struct {
	Sub   string `json:"sub"`
	Email string `json:"email"`
	Name  string `json:"name"`
}

type userContextKey struct{}

func randomToken() string {
	randomBytes := make([]byte, 32)
	if _, err := rand.Read(randomBytes); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(randomBytes)
}

func hashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func (service *Service) setCookie(w http.ResponseWriter, name, value string, maxAge time.Duration) {
	maxAgeSeconds := int(maxAge.Seconds())
	if maxAge < 0 {
		maxAgeSeconds = -1
	}
	http.SetCookie(w, &http.Cookie{
		Name: name, Value: value, Path: "/", HttpOnly: true, Secure: service.config.SecureCookie,
		SameSite: http.SameSiteLaxMode, MaxAge: maxAgeSeconds,
	})
}

func safeReturn(path string) string {
	if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || strings.Contains(path, "\\") {
		return "/"
	}
	return path
}

func (service *Service) tokenRequest(ctx context.Context, form url.Values) (*tokenResponse, error) {
	form.Set("client_id", service.config.ClientID)
	form.Set("client_secret", service.config.ClientSecret)
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := service.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	var tokenResp tokenResponse
	if err := json.Unmarshal(body, &tokenResp); err != nil {
		return nil, fmt.Errorf("token endpoint returned status %d", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK || tokenResp.Error != "" {
		if tokenResp.Error == "invalid_grant" {
			return nil, ErrReauth
		}
		return nil, fmt.Errorf("token endpoint: %s %s", tokenResp.Error, tokenResp.ErrorDescription)
	}
	return &tokenResp, nil
}

func parseIDToken(idToken string) (idClaims, error) {
	var claims idClaims
	parts := strings.Split(idToken, ".")
	if len(parts) != 3 {
		return claims, errors.New("malformed id_token")
	}
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return claims, err
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return claims, err
	}
	if claims.Sub == "" {
		return claims, errors.New("id_token without sub")
	}
	return claims, nil
}

func hasAllScopes(granted string, required []string) bool {
	have := make(map[string]bool)
	for _, scope := range strings.Fields(granted) {
		have[scope] = true
		switch scope {
		case "https://www.googleapis.com/auth/userinfo.email":
			have["email"] = true
		case "https://www.googleapis.com/auth/userinfo.profile":
			have["profile"] = true
		}
	}
	for _, requiredScope := range required {
		if !have[requiredScope] {
			return false
		}
	}
	return true
}

func (service *Service) saveLogin(ctx context.Context, claims idClaims, tokenResp *tokenResponse) (int64, error) {
	name := claims.Name
	if name == "" {
		name = claims.Email
	}
	var userID int64
	err := service.db.Pool.QueryRow(ctx,
		`INSERT INTO users (name, google_sub, email) VALUES ($1, $2, $3)
		 ON CONFLICT (google_sub) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email
		 RETURNING id`, name, claims.Sub, claims.Email).Scan(&userID)
	if err != nil {
		return 0, err
	}

	encryptedAccessToken, err := service.tokenCipher.Seal(tokenResp.AccessToken)
	if err != nil {
		return 0, err
	}
	var encryptedRefreshToken []byte // NULL => keep the previously stored one
	if tokenResp.RefreshToken != "" {
		if encryptedRefreshToken, err = service.tokenCipher.Seal(tokenResp.RefreshToken); err != nil {
			return 0, err
		}
	}
	_, err = service.db.Write(ctx,
		`INSERT INTO google_tokens (user_id, access_token_enc, refresh_token_enc, access_expires_at, scopes)
		 VALUES ($1, $2, $3, $4, $5)
		 ON CONFLICT (user_id) DO UPDATE SET
		   access_token_enc = EXCLUDED.access_token_enc,
		   refresh_token_enc = COALESCE(EXCLUDED.refresh_token_enc, google_tokens.refresh_token_enc),
		   access_expires_at = EXCLUDED.access_expires_at,
		   scopes = EXCLUDED.scopes, updated_at = now()`,
		userID, encryptedAccessToken, encryptedRefreshToken, time.Now().Add(time.Duration(tokenResp.ExpiresIn)*time.Second), tokenResp.Scope)
	return userID, err
}

func (service *Service) loadTokens(ctx context.Context, userID int64) (accessToken string, encryptedRefreshToken []byte, expiresAt time.Time, err error) {
	var encryptedAccessToken []byte
	err = service.db.Pool.QueryRow(ctx,
		`SELECT access_token_enc, refresh_token_enc, access_expires_at FROM google_tokens WHERE user_id = $1`,
		userID).Scan(&encryptedAccessToken, &encryptedRefreshToken, &expiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, expiresAt, ErrReauth
	}
	if err != nil {
		return "", nil, expiresAt, err
	}
	accessToken, err = service.tokenCipher.Open(encryptedAccessToken)
	return
}

func (service *Service) userFromRequest(r *http.Request) (User, bool) {
	cookie, err := r.Cookie(sessionCookie)
	if err != nil || cookie.Value == "" {
		return User{}, false
	}
	var user User
	var email *string
	err = service.db.Pool.QueryRow(r.Context(),
		`SELECT u.id, u.name, u.email
		 FROM sessions s
		 JOIN users u ON u.id = s.user_id
		 JOIN google_tokens gt ON gt.user_id = u.id
		 WHERE s.token_hash = $1 AND s.expires_at > now()`, hashToken(cookie.Value)).Scan(&user.ID, &user.Name, &email)
	if err != nil {
		return User{}, false
	}
	if email != nil {
		user.Email = *email
	}
	return user, true
}

var ErrReauth = errors.New("google authorization lost, sign in again")

type Config struct {
	ClientID     string
	ClientSecret string
	RedirectURI  string // must be registered in Google Cloud console
	FrontendURL  string // where to send the user after login (default "/")
	SecureCookie bool
}

type Service struct {
	config       Config
	db           *connection.DBClient
	tokenCipher  *Box
	httpClient   *http.Client
	refreshMutex sync.Mutex // token refresh
}

type User struct {
	ID    int64  `json:"userId"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

type MeResponse struct {
	Authenticated bool `json:"authenticated"`
	User
}

func NewServiceFromEnv(dbClient *connection.DBClient) (*Service, error) {
	config := Config{
		ClientID:     os.Getenv("GOOGLE_CLIENT_ID"),
		ClientSecret: os.Getenv("GOOGLE_CLIENT_SECRET"),
		RedirectURI:  os.Getenv("GOOGLE_REDIRECT_URI"),
		FrontendURL:  strings.TrimRight(os.Getenv("FRONTEND_URL"), "/"),
		SecureCookie: os.Getenv("COOKIE_SECURE") == "true",
	}
	if config.RedirectURI == "" {
		return nil, errors.New("GOOGLE_REDIRECT_URI is required")
	}
	if config.ClientID == "" || config.ClientSecret == "" {
		return nil, errors.New("GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are required")
	}
	tokenCipher, err := NewBox(os.Getenv("TOKEN_ENC_KEY"))
	if err != nil {
		return nil, err
	}
	return &Service{config: config, db: dbClient, tokenCipher: tokenCipher, httpClient: &http.Client{Timeout: 15 * time.Second}}, nil
}

func UserFrom(ctx context.Context) (User, bool) {
	user, ok := ctx.Value(userContextKey{}).(User)
	return user, ok
}

// GET /api/v1/auth/login?returnTo=/rankings
func (service *Service) Login(w http.ResponseWriter, r *http.Request) {
	state := randomToken()
	service.setCookie(w, stateCookie, state, 10*time.Minute)
	service.setCookie(w, returnCookie, url.QueryEscape(safeReturn(r.URL.Query().Get("returnTo"))), 10*time.Minute)

	query := url.Values{
		"client_id":     {service.config.ClientID},
		"redirect_uri":  {service.config.RedirectURI},
		"response_type": {"code"},
		"scope":         {strings.Join(scopes, " ")},
		"state":         {state},
		"access_type":   {"offline"}, // we need a refresh token
		"prompt":        {"consent"}, // Google sends refresh_token only with consent
	}
	http.Redirect(w, r, authorizeURL+"?"+query.Encode(), http.StatusFound)
}

// GET /api/v1/auth/callback?code=...&state=...
func (service *Service) Callback(w http.ResponseWriter, r *http.Request) {
	fail := func(message string, code int) {
		http.Error(w, message, code)
	}
	storedState, err := r.Cookie(stateCookie)
	if err != nil || subtle.ConstantTimeCompare([]byte(storedState.Value), []byte(r.URL.Query().Get("state"))) != 1 {
		fail("invalid state", http.StatusBadRequest)
		return
	}
	returnTo := "/"
	if returnCookieValue, err := r.Cookie(returnCookie); err == nil {
		if unescaped, err := url.QueryUnescape(returnCookieValue.Value); err == nil {
			returnTo = safeReturn(unescaped)
		}
	}
	service.setCookie(w, stateCookie, "", -1)
	service.setCookie(w, returnCookie, "", -1)

	if authError := r.URL.Query().Get("error"); authError != "" { // e.g. user pressed "Cancel"
		http.Redirect(w, r, service.config.FrontendURL+"/login?error="+url.QueryEscape(authError), http.StatusFound)
		return
	}

	tokenResp, err := service.tokenRequest(r.Context(), url.Values{
		"grant_type":   {"authorization_code"},
		"code":         {r.URL.Query().Get("code")},
		"redirect_uri": {service.config.RedirectURI},
	})
	if err != nil {
		log.Printf("auth callback code exchange failed: %v", err)
		fail("code exchange failed", http.StatusBadGateway)
		return
	}
	if !hasAllScopes(tokenResp.Scope, scopes) {
		log.Printf("auth callback missing required scopes: got %q", tokenResp.Scope)
		http.Redirect(w, r, service.config.FrontendURL+"/login?error=missing_scopes", http.StatusFound)
		return
	}
	claims, err := parseIDToken(tokenResp.IDToken)
	if err != nil {
		log.Printf("auth callback invalid id_token: %v", err)
		fail("invalid id_token", http.StatusBadGateway)
		return
	}

	userID, err := service.saveLogin(r.Context(), claims, tokenResp)
	if err != nil {
		log.Printf("auth callback saveLogin failed: %v", err)
		fail("could not save login", http.StatusInternalServerError)
		return
	}

	session := randomToken()
	_, err = service.db.Write(r.Context(),
		`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
		hashToken(session), userID, time.Now().Add(sessionTTL))
	if err != nil {
		log.Printf("auth callback session insert failed: %v", err)
		fail("could not create session", http.StatusInternalServerError)
		return
	}
	service.setCookie(w, sessionCookie, session, sessionTTL)
	http.Redirect(w, r, service.config.FrontendURL+returnTo, http.StatusFound)
}

// Return access token, refreshing it beforehand if necessary
func (service *Service) TokenFor(ctx context.Context, userID int64) (string, error) {
	accessToken, encryptedRefreshToken, expiresAt, err := service.loadTokens(ctx, userID)
	if err != nil {
		return "", err
	}
	if time.Until(expiresAt) > refreshSkew {
		return accessToken, nil
	}

	service.refreshMutex.Lock()
	defer service.refreshMutex.Unlock()
	// Somebody may have refreshed while we waited for the lock.
	if accessToken, encryptedRefreshToken, expiresAt, err = service.loadTokens(ctx, userID); err != nil {
		return "", err
	}
	if time.Until(expiresAt) > refreshSkew {
		return accessToken, nil
	}
	if len(encryptedRefreshToken) == 0 {
		_, _ = service.db.Write(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
		_, _ = service.db.Write(ctx, `DELETE FROM google_tokens WHERE user_id = $1`, userID)
		return "", ErrReauth
	}
	refreshToken, err := service.tokenCipher.Open(encryptedRefreshToken)
	if err != nil {
		_, _ = service.db.Write(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
		_, _ = service.db.Write(ctx, `DELETE FROM google_tokens WHERE user_id = $1`, userID)
		return "", ErrReauth
	}
	tokenResp, err := service.tokenRequest(ctx, url.Values{"grant_type": {"refresh_token"}, "refresh_token": {refreshToken}})
	if err != nil {
		if errors.Is(err, ErrReauth) {
			_, _ = service.db.Write(ctx, `DELETE FROM sessions WHERE user_id = $1`, userID)
			_, _ = service.db.Write(ctx, `DELETE FROM google_tokens WHERE user_id = $1`, userID)
		}
		return "", err
	}
	encryptedAccessToken, err := service.tokenCipher.Seal(tokenResp.AccessToken)
	if err != nil {
		return "", err
	}
	var newEncryptedRefreshToken []byte // Google only occasionally rotates it
	if tokenResp.RefreshToken != "" {
		if newEncryptedRefreshToken, err = service.tokenCipher.Seal(tokenResp.RefreshToken); err != nil {
			return "", err
		}
	}
	_, err = service.db.Write(ctx,
		`UPDATE google_tokens SET access_token_enc = $2, access_expires_at = $3,
		   refresh_token_enc = COALESCE($4, refresh_token_enc), updated_at = now()
		 WHERE user_id = $1`,
		userID, encryptedAccessToken, time.Now().Add(time.Duration(tokenResp.ExpiresIn)*time.Second), newEncryptedRefreshToken)
	return tokenResp.AccessToken, err
}

func (service *Service) RequireUser(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, ok := service.userFromRequest(r)
		if !ok {
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte(`{"authenticated":false}`))
			return
		}
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), userContextKey{}, user)))
	})
}

// GET /api/v1/auth/me
func (service *Service) Me(w http.ResponseWriter, r *http.Request) {
	user, ok := UserFrom(r.Context())
	if !ok {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(MeResponse{Authenticated: true, User: user})
}

// POST /api/v1/auth/logout.
// Drops the session only; Google tokens stay – relogin without a new consent screen
func (service *Service) Logout(w http.ResponseWriter, r *http.Request) {
	if cookie, err := r.Cookie(sessionCookie); err == nil {
		_, _ = service.db.Write(r.Context(), `DELETE FROM sessions WHERE token_hash = $1`, hashToken(cookie.Value))
	}
	service.setCookie(w, sessionCookie, "", -1)
	w.WriteHeader(http.StatusNoContent)
}
