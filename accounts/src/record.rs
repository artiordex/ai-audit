use chrono::{FixedOffset, NaiveDate, Utc};
use serde_json::{Map, Value};
use std::collections::HashSet;

const COMPANIES: [&str; 3] = ["early", "growth", "team"];
const REGIONS: [&str; 18] = [
    "unknown", "서울", "경기", "인천", "강원", "부산", "울산", "경남", "경북", "대구", "대전",
    "충남", "충북", "세종", "광주", "전남", "전북", "제주",
];
const SECTORS: [&str; 5] = ["unknown", "digital", "industry", "trade", "other"];
const SIZES: [&str; 4] = ["unknown", "planned", "small", "other"];
const AUDIENCES: [&str; 6] = ["youth", "founder", "startup", "sme", "micro", "individual"];
const PURPOSES: [&str; 9] = [
    "startup",
    "funds",
    "tech",
    "space",
    "global",
    "mentoring",
    "compliance",
    "employment",
    "living",
];
const SERVICES: [&str; 5] = ["SVC-001", "SVC-002", "SVC-003", "SVC-004", "SVC-005"];
const STAGES: [&str; 6] = [
    "watch",
    "preparing",
    "applied",
    "awarded",
    "declined",
    "done",
];
const AWARDS: [&str; 3] = ["agreement", "spending", "settlement"];

fn exact_fields(value: &Value, fields: &[&str]) -> bool {
    value.as_object().is_some_and(|object| {
        object.len() == fields.len() && fields.iter().all(|key| object.contains_key(*key))
    })
}

fn allowed(value: &Value, options: &[&str]) -> bool {
    value.as_str().is_some_and(|value| options.contains(&value))
}

fn digits(value: &str, max: usize) -> bool {
    !value.is_empty() && value.len() <= max && value.bytes().all(|b| b.is_ascii_digit())
}

fn notice_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 40
        && value.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
}

fn calendar_date(value: &str) -> Option<NaiveDate> {
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || !bytes[..4].iter().all(u8::is_ascii_digit)
        || !bytes[5..7].iter().all(u8::is_ascii_digit)
        || !bytes[8..].iter().all(u8::is_ascii_digit)
    {
        return None;
    }
    NaiveDate::parse_from_str(value, "%Y-%m-%d").ok()
}

fn valid_founded(value: &Value, size: &Value, today: NaiveDate) -> bool {
    value.as_str().is_some_and(|text| {
        text.is_empty()
            || (size.as_str() != Some("planned")
                && calendar_date(text).is_some_and(|date| {
                    date >= NaiveDate::from_ymd_opt(1800, 1, 1).expect("constant date")
                        && date <= today
                }))
    })
}

fn string_set(value: &Value, max: usize, accepts: impl Fn(&str) -> bool) -> bool {
    value.as_array().is_some_and(|array| {
        if array.len() > max {
            return false;
        }
        let mut seen = HashSet::with_capacity(array.len());
        array.iter().all(|value| {
            value
                .as_str()
                .is_some_and(|text| accepts(text) && seen.insert(text))
        })
    })
}

fn valid_preferences(value: &Value) -> bool {
    exact_fields(value, &["audience", "interests"])
        && allowed(&value["audience"], &AUDIENCES)
        && string_set(&value["interests"], PURPOSES.len(), |id| {
            PURPOSES.contains(&id)
        })
}

fn valid_profile(value: &Value, today: NaiveDate) -> bool {
    let shape = if let Some(preferences) = value.get("preferences") {
        exact_fields(
            value,
            &[
                "region",
                "sector",
                "size",
                "founded",
                "services",
                "preferences",
            ],
        ) && valid_preferences(preferences)
    } else {
        exact_fields(value, &["region", "sector", "size", "founded", "services"])
    };
    shape
        && allowed(&value["region"], &REGIONS)
        && allowed(&value["sector"], &SECTORS)
        && allowed(&value["size"], &SIZES)
        && valid_founded(&value["founded"], &value["size"], today)
        && string_set(&value["services"], SERVICES.len(), |id| {
            SERVICES.contains(&id)
        })
}

fn saved_key(value: &str, company: &str) -> bool {
    let mut fields = value.split(':');
    if fields.next() != Some(company) {
        return false;
    }
    match (fields.next(), fields.next(), fields.next(), fields.next()) {
        (Some(id), None, None, None) => notice_id(id),
        (Some("law"), Some("법령" | "행정규칙"), Some(serial), None) => digits(serial, 32),
        _ => false,
    }
}

fn step_key(value: &str, company: &str) -> bool {
    let mut fields = value.split(':');
    match (
        fields.next(),
        fields.next(),
        fields.next(),
        fields.next(),
        fields.next(),
    ) {
        (Some(owner), Some(id), Some(version), Some(step), None) => {
            owner == company && notice_id(id) && digits(version, 4) && digits(step, 3)
        }
        _ => false,
    }
}

fn application_key(value: &str, company: &str) -> bool {
    let mut fields = value.split(':');
    match (fields.next(), fields.next(), fields.next(), fields.next()) {
        (Some(owner), Some(id), Some(version), None) => {
            owner == company && notice_id(id) && digits(version, 4)
        }
        _ => false,
    }
}

fn valid_due(value: &Value) -> bool {
    value.as_object().is_some_and(|object| {
        object.iter().all(|(key, date)| {
            AWARDS.contains(&key.as_str()) && date.as_str().and_then(calendar_date).is_some()
        })
    })
}

fn valid_application(value: &Value) -> bool {
    let Some(object) = value.as_object() else {
        return false;
    };
    object
        .keys()
        .all(|k| matches!(k.as_str(), "stage" | "next" | "due" | "documents"))
        && object.get("due").is_none_or(valid_due)
        && object.get("documents").is_none_or(|docs| {
            docs.as_object().is_some_and(|map| {
                map.iter().all(|(key, state)| {
                    matches!(
                        key.as_str(),
                        "form"
                            | "plan"
                            | "business"
                            | "certificate"
                            | "tax"
                            | "consent"
                            | "budget"
                            | "other"
                    ) && matches!(state.as_str(), Some("missing" | "ready"))
                })
            })
        })
        && allowed(&value["stage"], &STAGES)
        && value["next"]
            .as_str()
            .is_some_and(|date| date.is_empty() || calendar_date(date).is_some())
}

fn valid_applications(value: &Value, company: &str) -> bool {
    value
        .as_object()
        .is_some_and(|object: &Map<String, Value>| {
            object.len() <= 500
                && object
                    .iter()
                    .all(|(key, app)| application_key(key, company) && valid_application(app))
        })
}

fn impact_key(value: &str, company: &str) -> bool {
    if value.len() > 96 {
        return false;
    }
    let mut parts = value.split(':');
    if parts.next() != Some(company) {
        return false;
    }
    match (
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
    ) {
        (
            Some("law"),
            Some("법령" | "행정규칙"),
            Some(serial),
            Some(criterion),
            Some(service),
            None,
        ) => {
            digits(serial, 32)
                && serial.bytes().any(|b| b != b'0')
                && criterion.split_once('-').is_some_and(|(prefix, number)| {
                    (2..=6).contains(&prefix.len())
                        && prefix.bytes().all(|b| b.is_ascii_uppercase())
                        && number.len() >= 2
                        && digits(number, 4)
                })
                && SERVICES.contains(&service)
        }
        (Some("policy"), Some(notice), Some(version), Some(index), None, None) => {
            notice_id(notice)
                && digits(version, 4)
                && !version.starts_with('0')
                && digits(index, 2)
                && (index.len() == 1 || matches!(index.as_bytes()[0], b'1' | b'2'))
        }
        _ => false,
    }
}

const FOLLOWUPS: [&str; 4] = ["source", "scope", "evidence", "conditions"];

fn valid_impact_reviews(value: &Value, company: &str) -> bool {
    value.as_object().is_some_and(|reviews| {
        reviews.len() <= 500
            && reviews.iter().all(|(key, record)| {
                impact_key(key, company)
                    && exact_fields(record, &["stage", "due", "next", "followup"])
                    && allowed(&record["stage"], &["planned", "reviewing", "recorded"])
                    && ["due", "next"].iter().all(|field| {
                        record[*field]
                            .as_str()
                            .is_some_and(|date| date.is_empty() || calendar_date(date).is_some())
                    })
                    && (allowed(&record["followup"], &FOLLOWUPS)
                        || (record["followup"] == "none" && record["next"] == ""))
            })
    })
}

fn receipt_key(value: &str, company: &str) -> bool {
    if let Some(review) = value.strip_prefix("review-") {
        let Some((action, target)) = review.split_once(':') else {
            return false;
        };
        let mut fields = target.rsplitn(3, ':');
        return matches!(fields.next(), Some("week" | "tomorrow" | "today" | "late"))
            && fields.next().and_then(calendar_date).is_some()
            && fields.next().is_some_and(|key| impact_key(key, company))
            && (action == "due" || FOLLOWUPS.contains(&action));
    }
    let mut parts = value.split(':');
    let (Some(kind), Some(id), Some(version), Some(date), Some(period), None) = (
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
        parts.next(),
    ) else {
        return false;
    };
    // A guide with no publication day uses its edition, never a review date.
    if date == "undated" {
        return matches!(kind, "changed" | "cancelled")
            && period == "benefit"
            && notice_id(id)
            && digits(version, 4)
            && !version.starts_with('0');
    }
    if calendar_date(date).is_none() {
        return false;
    }
    if kind == "effective" || kind == "edition" {
        if !matches!(id, "law" | "rule") || !digits(version, 32) {
            return false;
        }
    } else if !notice_id(id) || !digits(version, 4) {
        return false;
    }
    match kind {
        "edition" => period == "published" && version.bytes().any(|b| b != b'0'),
        "new" | "changed" | "cancelled" => period == "published",
        "effective" | "deadline" | "followup" | "award" | "agreement" | "spending"
        | "settlement" => {
            matches!(period, "week" | "tomorrow" | "today" | "late")
        }
        _ => false,
    }
}

/// Accept the public record schema for the authenticated workspace's company.
/// The caller supplies the company from the workspace, never from the request.
pub fn valid(value: &Value, company: &str) -> bool {
    let kst = FixedOffset::east_opt(9 * 3600).expect("constant offset");
    let today = Utc::now().with_timezone(&kst).date_naive();
    let Some(object) = value.as_object() else {
        return false;
    };
    COMPANIES.contains(&company)
        && object.keys().all(|key| {
            matches!(
                key.as_str(),
                "profile" | "saved" | "steps" | "applications" | "readAlerts" | "impactReviews"
            )
        })
        && object
            .get("readAlerts")
            .is_none_or(|receipts| string_set(receipts, 500, |key| receipt_key(key, company)))
        && object
            .get("impactReviews")
            .is_none_or(|reviews| valid_impact_reviews(reviews, company))
        && valid_profile(&value["profile"], today)
        && string_set(&value["saved"], 2000, |key| saved_key(key, company))
        && string_set(&value["steps"], 2000, |key| step_key(key, company))
        && valid_applications(&value["applications"], company)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn sample() -> Value {
        json!({
            "profile": {"region": "서울", "sector": "digital", "size": "small",
                "founded": "2025-03-20", "services": ["SVC-001","SVC-005"]},
            "saved": ["early:seoul-ir", "early:law:법령:273195", "early:law:행정규칙:12"],
            "steps": ["early:seoul-ir:1:0", "early:seoul-ir:1:100"],
            "applications": {
                "early:seoul-ir:1": {"stage": "awarded", "next": "2028-02-29",
                    "due": {"agreement":"2028-02-01","settlement":"2028-03-01"}}
            }
        })
    }

    #[test]
    fn document_records_allow_only_predefined_categories_and_states() {
        let mut value = sample();
        let path = "early:seoul-ir:1";
        value["applications"][path]["documents"] = json!({"form":"ready","business":"missing"});
        assert!(valid(&value, "early"));
        for docs in [
            json!([]),
            json!(null),
            json!({"other":"free text"}),
            json!({"filename":"ready"}),
        ] {
            value["applications"][path]["documents"] = docs;
            assert!(!valid(&value, "early"));
        }
    }

    #[test]
    fn review_keys_are_company_edition_and_task_scoped() {
        for key in [
            "early:law:법령:282791:AIA-3101:SVC-001",
            "early:law:행정규칙:001:AB-00:SVC-005",
            "early:policy:finance-plan:1:0",
            "early:policy:finance-plan:9999:29",
        ] {
            let mut value = sample();
            value["impactReviews"] = json!({(key):{"stage":"reviewing","due":"2028-02-29","followup":"conditions","next":"2028-03-01"}});
            value["readAlerts"] = json!([
                format!("review-due:{key}:2028-02-29:tomorrow"),
                format!("review-conditions:{key}:2028-03-01:week")
            ]);
            assert!(valid(&value, "early"));
            for (field, invalid) in [
                ("stage", "approved"),
                ("due", "2027-02-29"),
                ("next", "12:00"),
                ("followup", "none"),
                ("note", "other"),
            ] {
                let mut altered = value.clone();
                altered["impactReviews"][key][field] = json!(invalid);
                assert!(!valid(&altered, "early"));
            }
        }
        for key in [
            "growth:law:법령:1:AB-10:SVC-001",
            "early:law:법령:0:AB-10:SVC-001",
            "early:law:행정규칙:001:A-00:SVC-003",
            "early:law:법령:1:AB-10:SVC-009",
            "early:policy:finance-plan:01:1",
            "early:policy:finance-plan:1:01",
            "early:policy:finance-plan:1:30",
            "team:policy:finance-plan:1:0",
            "early:policy:finance-plan:1:0:0",
        ] {
            assert!(!impact_key(key, "early"));
            assert!(!receipt_key(
                &format!("review-source:{key}:2028-02-29:late"),
                "early"
            ));
        }
        for key in [
            "review-none:early:policy:test:1:0:2027-02-28:today",
            "review-scope:early:policy:test:1:0:2027-02-29:late",
            "review-due:early:policy:test:1:0:2027-02-28:published",
        ] {
            assert!(!receipt_key(key, "early"));
        }
    }

    #[test]
    fn review_count_is_limited_and_required_fields_cannot_be_replaced() {
        let mut record = sample();
        record["impactReviews"] = json!({});
        for version in 1..=500 {
            record["impactReviews"][format!("early:policy:finance-plan:{version}:0")] = json!({
                "stage":"planned","due":"","next":"","followup":"none"
            });
        }
        assert!(valid(&record, "early"));
        record["impactReviews"]["early:policy:finance-plan:501:0"] = json!({
            "stage":"recorded","due":"","next":"","followup":"none"
        });
        assert!(!valid(&record, "early"));
        for key in ["saved", "steps", "applications", "profile"] {
            let mut record = sample();
            record.as_object_mut().unwrap().remove(key);
            record["impactReviews"] = json!({});
            assert!(!valid(&record, "early"));
        }
    }

    #[test]
    fn validates_optional_notification_receipts() {
        let mut value = sample();
        let key = "deadline:seoul-ir:1:2027-01-03:week";
        value["readAlerts"] = json!([
            key,
            "changed:seoul-ir:2:2026-12-27:published",
            "changed:training-account:2:undated:benefit",
            "cancelled:housing-benefit:9999:undated:benefit",
            "edition:law:123456:2026-12-27:published",
            "edition:rule:123456:2026-12-27:published",
            "effective:law:123:2027-01-01:today"
        ]);
        assert!(valid(&value, "early"));
        for invalid in [
            json!(null),
            json!([key, key]),
            json!(["new:late:1:2027-02-30:published"]),
            json!(["new:guide:2:undated:benefit"]),
            json!(["deadline:guide:2:undated:benefit"]),
            json!(["changed:guide:0:undated:benefit"]),
            json!(["changed:guide:02:undated:benefit"]),
            json!(["changed:guide:10000:undated:benefit"]),
            json!(["changed:Guide:2:undated:benefit"]),
            json!(["changed:guide:2:undated:published"]),
            json!(["cancelled:guide:2:2026-12-27:benefit"]),
            json!(["title"]),
            json!(["deadline:late:1:2027-02-28:published"]),
            json!(["edition:law:0000:2027-02-28:published"]),
            json!(["edition:law:123456:2027-02-28:week"]),
            json!(["edition:other:123:2027-02-28:published"]),
        ] {
            value["readAlerts"] = invalid;
            assert!(!valid(&value, "early"));
        }
    }

    #[test]
    fn accepts_only_the_authenticated_company() {
        let record = sample();
        assert!(valid(&record, "early"));
        for owner in ["growth", "team", "unknown"] {
            assert!(!valid(&record, owner));
        }
        for (field, data) in [
            ("saved", json!(["growth:seoul-ir"])),
            ("steps", json!(["team:seoul-ir:1:0"])),
            (
                "applications",
                json!({"growth:seoul-ir:1":{"stage":"watch","next":""}}),
            ),
        ] {
            let mut record = sample();
            record[field] = data;
            assert!(!valid(&record, "early"));
        }
    }

    #[test]
    fn accepts_optional_preferences_and_rejects_unknown_fields_and_values() {
        assert!(valid(&sample(), "early"));
        for audience in AUDIENCES {
            for interests in [json!([]), json!(PURPOSES)] {
                let mut record = sample();
                record["profile"]["preferences"] =
                    json!({"audience":audience,"interests":interests});
                assert!(valid(&record, "early"));
            }
        }
        for value in [
            Value::Null,
            json!([]),
            json!({}),
            json!({"audience":"founder"}),
            json!({"interests":[]}),
            json!({"audience":"constructor","interests":[]}),
            json!({"audience":"other","interests":[]}),
            json!({"audience":"founder","interests":null}),
            json!({"audience":"founder","interests":"funds"}),
            json!({"audience":"founder","interests":["other"]}),
            json!({"audience":"founder","interests":["constructor"]}),
            json!({"audience":"founder","interests":[null]}),
            json!({"audience":"founder","interests":["funds","funds"]}),
            json!({"audience":"founder","interests":["startup","funds","tech","space","global","mentoring","compliance","funds"]}),
            json!({"audience":"founder","interests":[],"note":"synthetic sample"}),
        ] {
            let mut record = sample();
            record["profile"]["preferences"] = value;
            assert!(!valid(&record, "early"));
        }
    }

    #[test]
    fn rejects_non_public_values_and_invalid_dates() {
        for (key, value) in [
            ("name", json!("synthetic company")),
            ("services", json!(["SVC-006"])),
            ("services", json!(["SVC-001", "SVC-001"])),
            ("region", json!("other")),
            ("founded", json!("1799-12-31")),
            ("founded", json!("9999-01-01")),
            ("founded", json!("2024-02-30")),
            ("size", json!("planned")),
        ] {
            let mut record = sample();
            record["profile"][key] = value;
            assert!(!valid(&record, "early"));
        }
        for app in [
            json!({"stage":"watch","next":"2027-02-29"}),
            json!({"stage":"watch","next":"","due":{"unknown":"2027-02-01"}}),
            json!({"stage":"watch","next":"","due":{"agreement":""}}),
            json!({"stage":"watch","next":"","note":"text"}),
            json!({"stage":"waiting","next":""}),
        ] {
            let mut record = sample();
            record["applications"]["early:seoul-ir:1"] = app;
            assert!(!valid(&record, "early"));
        }
    }

    #[test]
    fn rejects_extra_fields_duplicates_and_malformed_keys() {
        for keys in [
            json!(["early:seoul-ir", "early:seoul-ir"]),
            json!(["early:law:법령:12:3"]),
            json!(["early:law:개인:12"]),
            json!(["early:law:법령:"]),
            json!(["early:notice\n"]),
            json!([format!("early:{}", "a".repeat(41))]),
        ] {
            let mut record = sample();
            record["saved"] = keys;
            assert!(!valid(&record, "early"));
        }
        let mut record = sample();
        record["profiles"] = json!({});
        assert!(!valid(&record, "early"));
        let mut record = sample();
        record["steps"] = json!(["early:seoul-ir:1:0", "early:seoul-ir:1:0"]);
        assert!(!valid(&record, "early"));
        let mut record = sample();
        record["steps"] = json!(["early:seoul-ir:12345:0"]);
        assert!(!valid(&record, "early"));
    }
}
