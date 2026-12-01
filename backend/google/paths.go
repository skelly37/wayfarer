package google

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/url"
	responses "wayfarer/google/responses"
)

const API = "https://health.googleapis.com/v4/users/me"
const ProfileURL = "https://people.googleapis.com/v1/people"

// URL
func List(dataType string) string {
	res, err := url.JoinPath("dataTypes", dataType, "dataPoints")
	if err != nil {
		panic(err)
	}
	return res
}

func RollUp(dataType string) string {
	return List(dataType) + ":rollUp"
}

func DailyRollUp(dataType string) string {
	return List(dataType) + ":dailyRollUp"
}

func Tcx(exerciseId string) string {
	res, err := url.JoinPath(List("exercise"), exerciseId)
	if err != nil {
		panic(err)
	}
	return res + ":exportExerciseTcx"
}

// URL Params
func TcxParams() url.Values {
	return url.Values{
		"alt": {"media"},
	}
}

func Filter(filter string) url.Values {
	return url.Values{
		"filter": {filter},
	}
}

// Body
func RollUpBody(startTime string, endTime string, windowSeconds int) io.Reader {
	return RollUpBodyPaged(startTime, endTime, windowSeconds, "")
}

func RollUpBodyPaged(startTime string, endTime string, windowSeconds int, pageToken string) io.Reader {
	payload := map[string]interface{}{
		"range": map[string]interface{}{
			"startTime": startTime,
			"endTime":   endTime,
		},
		"windowSize": fmt.Sprintf("%ds", windowSeconds),
	}
	if pageToken != "" {
		payload["pageToken"] = pageToken
	}

	data, err := json.Marshal(payload)
	if err != nil {
		panic(err)
	}

	return bytes.NewReader(data)
}

func DailyRollUpBody(start responses.Date, end responses.Date) io.Reader {
	return DailyRollUpBodyPaged(start, end, "")
}

func DailyRollUpBodyPaged(start responses.Date, end responses.Date, pageToken string) io.Reader {
	payload := map[string]interface{}{
		"range": map[string]interface{}{
			"start": map[string]interface{}{
				"date": start,
			},
			"end": map[string]interface{}{
				"date": end,
			},
		},
		"windowSizeDays": 1,
	}
	if pageToken != "" {
		payload["pageToken"] = pageToken
	}

	data, err := json.Marshal(payload)
	if err != nil {
		panic(err)
	}

	return bytes.NewReader(data)
}
