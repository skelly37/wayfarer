package google

import "net/url"

const API = "https://health.googleapis.com/v4/users/me"
const ProfileURL = "https://people.googleapis.com/v1/people/me"

func List(dataType string) string {
	res, err := url.JoinPath("dataTypes", dataType, "dataPoints")
	if err != nil {
		panic(err)
	}
	return res
}

func Filter(dataType string, filter string) string {
	return List(dataType) + "?filter=" + url.QueryEscape(filter)
}

func RollUp(dataType string) string {
	return List(dataType) + ":rollup"
}

func DailyRollUp(dataType string) string {
	return List(dataType) + ":dailyRollup"
}

func Tcx(exerciseId string) string {
	res, err := url.JoinPath(List("exercise"), exerciseId)
	if err != nil {
		panic(err)
	}
	return res + ":exportExerciseTcx"
}

func TcxParams() url.Values {
	return url.Values{
		"alt": {"media"},
	}
}
