pub(crate) mod report;
use crate::catalog::{Catalog, Origin};
use chrono::{DateTime, FixedOffset, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

macro_rules! string_enum {
    ($name:ident { $($variant:ident),+ $(,)? }) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
        #[serde(rename_all = "snake_case")]
        pub enum $name { $($variant),+ }
    };
}

string_enum!(Topic {
    Ai,
    Privacy,
    Security,
    Public
});
string_enum!(Tag {
    AiUse,
    Generative,
    Decision,
    Personal,
    Cloud,
    Public
});
string_enum!(Team {
    Product,
    Engineering,
    Security,
    Legal,
    Operations
});
string_enum!(Stage { Todo, Doing, Done });
string_enum!(EvidenceKind {
    Notice,
    Procedure,
    Record,
    Assessment
});
string_enum!(Priority { High, Medium, Low });
string_enum!(ChangeType {
    Created,
    Updated,
    Deleted
});
string_enum!(ActivityKind {
    Import,
    Service,
    Review,
    Evidence
});

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum DocumentType {
    #[serde(rename = "법령")]
    Law,
    #[serde(rename = "행정규칙")]
    Rule,
    #[serde(rename = "시행령")]
    Decree,
    #[serde(rename = "가이드라인")]
    Guideline,
    #[serde(rename = "고시")]
    Notice,
    #[serde(rename = "지침")]
    Instruction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Service {
    pub id: String,
    name: String,
    team: Team,
    tags: Vec<Tag>,
}

impl Service {
    fn matches(&self, tag: Tag) -> bool {
        self.tags.contains(&tag)
            || (tag == Tag::AiUse
                && self
                    .tags
                    .iter()
                    .any(|t| matches!(t, Tag::Generative | Tag::Decision)))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct KpickEvent {
    source_id: String,
    document_id: String,
    title: String,
    organization: String,
    source_url: String,
    published_at: String,
    collected_at: String,
    document_type: DocumentType,
    version: u32,
    content_hash: String,
    change_type: ChangeType,
    content_ref: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    promulgation_number: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    law_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Criterion {
    pub(crate) id: String,
    pub(crate) article: String,
    pub(crate) tag: Tag,
    pub(crate) question: String,
    pub(crate) action: String,
    pub(crate) priority: Priority,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Policy {
    event: KpickEvent,
    topic: Topic,
    effective: String,
    summary: String,
    criteria: Vec<Criterion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    review_due: Option<String>,
    previous: Vec<KpickEvent>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    history: Vec<PolicyHistory>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct PolicyHistory {
    version: u32,
    summary: String,
    effective: String,
    criteria: Vec<Criterion>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Review {
    id: String,
    service: String,
    document: String,
    criterion: String,
    version: u32,
    team: Team,
    due: String,
    stage: Stage,
    evidence: Vec<Evidence>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Evidence {
    id: String,
    kind: EvidenceKind,
    date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Activity {
    date: String,
    kind: ActivityKind,
    #[serde(rename = "ref")]
    reference: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    stage: Option<Stage>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    version: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    evidence: Option<String>,
}

impl Activity {
    fn new(kind: ActivityKind, reference: String) -> Self {
        Self {
            date: today(),
            kind,
            reference,
            stage: None,
            version: None,
            evidence: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub revision: u64,
    pub services: Vec<Service>,
    policies: Vec<Policy>,
    reviews: Vec<Review>,
    activities: Vec<Activity>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedReview {
    review: Review,
    service: Service,
    archived_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Snapshot {
    #[serde(flatten)]
    pub workspace: Workspace,
    #[serde(default)]
    archived_reviews: Vec<ArchivedReview>,
    #[serde(default)]
    archived_policies: Vec<Policy>,
}

#[derive(Debug, Serialize)]
pub struct ArchiveResponse {
    revision: u64,
    records: Vec<ArchiveRecord>,
}

#[derive(Debug, Serialize)]
struct ArchiveRecord {
    review: Review,
    archived_at: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionRequest {
    pub revision: u64,
    pub action: Action,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Action {
    Service {
        id: Option<String>,
        name: String,
        team: Team,
        tags: Vec<Tag>,
    },
    Import {
        event: Box<KpickEvent>,
        topic: Topic,
        effective: String,
        summary: String,
        criteria: Vec<Criterion>,
    },
    Review {
        id: String,
        team: Team,
        due: String,
        stage: Stage,
    },
    Evidence {
        id: String,
        kind: EvidenceKind,
    },
}

type DomainResult<T = ()> = Result<T, &'static str>;

fn today() -> String {
    let kst = FixedOffset::east_opt(9 * 3600).expect("valid KST offset");
    Utc::now()
        .with_timezone(&kst)
        .format("%Y-%m-%d")
        .to_string()
}

pub(crate) fn valid_date(value: &str) -> bool {
    use chrono::Datelike;
    value.len() == 10
        && NaiveDate::parse_from_str(value, "%Y-%m-%d")
            .is_ok_and(|date| date.year() > 0 && date.format("%Y-%m-%d").to_string() == value)
}

fn valid_id(value: &str, prefix: &str) -> bool {
    value.strip_prefix(prefix).is_some_and(|suffix| {
        (3..=8).contains(&suffix.len()) && suffix.bytes().all(|byte| byte.is_ascii_digit())
    })
}

pub(crate) fn valid_criterion_id(value: &str) -> bool {
    value.split_once('-').is_some_and(|(prefix, suffix)| {
        (2..=6).contains(&prefix.len())
            && prefix.bytes().all(|byte| byte.is_ascii_uppercase())
            && (2..=4).contains(&suffix.len())
            && suffix.bytes().all(|byte| byte.is_ascii_digit())
    })
}

pub(crate) fn valid_text(value: &str, limit: usize) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty()
        && trimmed.chars().count() <= limit
        && value == trimmed
        && !value
            .chars()
            .any(|c| c.is_control() || matches!(c, '<' | '>' | '@' | '\\' | '`'))
        && !value.contains("://")
        && !value.contains("sk-")
        && !value.contains("Bearer ")
}

fn next_id<'a>(prefix: &str, ids: impl Iterator<Item = &'a str>) -> DomainResult<String> {
    let max = ids
        .filter_map(|id| id.strip_prefix(prefix)?.parse::<u32>().ok())
        .max()
        .unwrap_or(0);
    let next = max
        .checked_add(1)
        .filter(|id| *id <= 99_999_999)
        .ok_or("식별자 한도 초과")?;
    Ok(format!("{prefix}{next:03}"))
}

fn validate_service(name: &str, tags: &[Tag]) -> DomainResult {
    if !valid_text(name, 60) {
        return Err("서비스 이름은 1~60자의 합성 데이터만 사용할 수 있습니다");
    }
    if tags.is_empty()
        || tags.len() > 6
        || tags.iter().copied().collect::<HashSet<_>>().len() != tags.len()
    {
        return Err("서비스 특성을 중복 없이 하나 이상 선택하세요");
    }
    Ok(())
}

fn validate_policy(
    event: &KpickEvent,
    effective: &str,
    summary: &str,
    criteria: &[Criterion],
) -> DomainResult {
    if event.source_id != "KP-SAMPLE"
        || !event.law_id.is_empty()
        || !event.promulgation_number.is_empty()
        || !valid_id(&event.document_id, "DOC-")
        || event.version == 0
        || event.version > 99_999_999
        || event.source_url != format!("https://example.invalid/{}", event.document_id)
        || event.content_ref != format!("sample://{}/{}", event.document_id, event.version)
    {
        return Err("Kpick 합성 표본의 출처와 문서 ID를 확인하세요");
    }
    if !valid_text(&event.title, 120)
        || !valid_text(&event.organization, 80)
        || !valid_text(summary, 400)
    {
        return Err("제목, 기관 또는 변경 요약의 형식 오류");
    }
    if !valid_date(&event.published_at)
        || !valid_date(effective)
        || DateTime::parse_from_rfc3339(&event.collected_at).is_err()
        || event.collected_at.len() > 40
    {
        return Err("게시일, 시행일, 수집 시각을 확인하세요");
    }
    if event.content_hash.len() != 64
        || !event
            .content_hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
    {
        return Err("콘텐츠 해시는 64자리 소문자 16진수여야 합니다");
    }
    if event.change_type == ChangeType::Deleted {
        if !criteria.is_empty() {
            return Err("삭제 표본에는 검토 기준을 입력할 수 없습니다");
        }
    } else if criteria.is_empty() || criteria.len() > 5 {
        return Err("검토 기준을 한 개 이상, 다섯 개 이하로 입력하세요");
    }
    let mut ids = HashSet::new();
    for criterion in criteria {
        if !valid_criterion_id(&criterion.id)
            || !ids.insert(&criterion.id)
            || !valid_text(&criterion.article, 80)
            || !valid_text(&criterion.question, 180)
            || !valid_text(&criterion.action, 180)
        {
            return Err("검토 기준 ID, 조항, 점검 질문 또는 대응 방안을 확인하세요");
        }
    }
    Ok(())
}

impl Snapshot {
    pub fn archive(&self) -> ArchiveResponse {
        ArchiveResponse {
            revision: self.workspace.revision,
            records: self
                .archived_reviews
                .iter()
                .rev()
                .map(|record| ArchiveRecord {
                    review: record.review.clone(),
                    archived_at: record.archived_at.clone(),
                })
                .collect(),
        }
    }

    pub fn apply(&mut self, action: Action) -> DomainResult {
        match action {
            Action::Service {
                id,
                name,
                team,
                tags,
            } => self.save_service(id, name, team, tags)?,
            Action::Import {
                event,
                topic,
                effective,
                summary,
                criteria,
            } => {
                validate_policy(&event, &effective, &summary, &criteria)?;
                self.import(*event, topic, effective, summary, criteria, None)?;
            }
            Action::Review {
                id,
                team,
                due,
                stage,
            } => self.set_review(id, team, due, stage)?,
            Action::Evidence { id, kind } => self.add_evidence(id, kind)?,
        }
        self.check_limits()
    }

    fn check_limits(&self) -> DomainResult {
        if self.workspace.reviews.len() > 2000
            || self.workspace.activities.len() > 10_000
            || self.archived_reviews.len() > 20_000
        {
            return Err("워크스페이스 표본 보관 한도 초과");
        }
        Ok(())
    }

    fn save_service(
        &mut self,
        id: Option<String>,
        name: String,
        team: Team,
        tags: Vec<Tag>,
    ) -> DomainResult {
        validate_service(&name, &tags)?;
        let workspace = &mut self.workspace;
        if workspace.services.iter().any(|service| {
            Some(&service.id) != id.as_ref() && service.name.to_lowercase() == name.to_lowercase()
        }) {
            return Err("이미 등록된 서비스 이름입니다");
        }
        let service_id = match id {
            Some(id) => {
                let existing = workspace
                    .services
                    .iter_mut()
                    .find(|service| service.id == id)
                    .ok_or("서비스를 찾을 수 없습니다")?;
                let new = Service {
                    id: id.clone(),
                    name,
                    team,
                    tags,
                };
                let tags_changed = existing.tags.iter().copied().collect::<HashSet<_>>()
                    != new.tags.iter().copied().collect::<HashSet<_>>();
                let old = existing.clone();
                *existing = new;
                if tags_changed {
                    let archived = &mut self.archived_reviews;
                    workspace.reviews.retain(|review| {
                        if review.service == id {
                            archived.push(ArchivedReview {
                                review: review.clone(),
                                service: old.clone(),
                                archived_at: today(),
                            });
                            false
                        } else {
                            true
                        }
                    });
                }
                id
            }
            None => {
                if workspace.services.len() >= 50 {
                    return Err("서비스 등록 한도 초과");
                }
                let id = next_id(
                    "SVC-",
                    workspace.services.iter().map(|service| service.id.as_str()),
                )?;
                workspace.services.push(Service {
                    id: id.clone(),
                    name,
                    team,
                    tags,
                });
                id
            }
        };
        self.reconcile()?;
        self.workspace
            .activities
            .insert(0, Activity::new(ActivityKind::Service, service_id));
        Ok(())
    }

    // Only this path can create a law-backed workspace policy. No event or
    // questions supplied by the browser are used to identify a reference pack.
    pub fn publish(
        &mut self,
        catalog: &Catalog,
        kind: &str,
        serial: &str,
        due: String,
    ) -> DomainResult {
        let edition = catalog
            .editions
            .iter()
            .find(|item| item.record.kind == kind && item.record.serial == serial)
            .ok_or("법령 판본을 찾을 수 없습니다.")?;
        let record = &edition.record;
        let pack = edition
            .pack
            .as_ref()
            .ok_or("먼저 판본별 검토 기준을 등록하세요.")?;
        if !valid_date(&due) {
            return Err("업무 기한을 확인하세요.");
        }
        let now = today();
        if record.effective > now || record.published > now {
            return Err("시행 예정 판본은 현재 과제로 반영할 수 없습니다.");
        }
        if catalog.editions.iter().any(|item| {
            item.origin == Origin::Reference
                && item.record.title == record.title
                && item.record.kind == kind
                && item.record.effective <= now
                && item.record.effective > record.effective
        }) {
            return Err("이후 시행된 참고 판본을 확인하세요.");
        }
        let prefix = format!("law:{kind}:");
        let content_ref = format!("{prefix}{serial}");
        let current =
            self.workspace.policies.iter().find(|p| {
                p.event.content_ref.starts_with(&prefix) && p.event.title == record.title
            });
        let (document_id, version, change_type) = if let Some(old) = current {
            if old.event.content_ref == content_ref
                || old.previous.iter().any(|v| v.content_ref == content_ref)
            {
                return Err("이미 반영한 판본입니다.");
            }
            if record.published < old.event.published_at
                || record.effective < old.effective
                || (record.published == old.event.published_at && record.effective == old.effective)
            {
                return Err("이전 판본 또는 순서가 불명확한 판본은 덮어쓸 수 없습니다.");
            }
            if !record.law_id.is_empty()
                && !old.event.law_id.is_empty()
                && record.law_id.trim_start_matches('0') != old.event.law_id.trim_start_matches('0')
            {
                return Err("법령 식별번호가 다른 동명 자료입니다.");
            }
            (
                old.event.document_id.clone(),
                old.event.version + 1,
                ChangeType::Updated,
            )
        } else {
            (
                next_id(
                    "LAW-",
                    self.workspace
                        .policies
                        .iter()
                        .map(|p| p.event.document_id.as_str()),
                )?,
                1,
                ChangeType::Created,
            )
        };
        let event = KpickEvent {
            source_id: match edition.origin {
                Origin::Reference => "K-REFERENCE",
                Origin::Kpick => "KP-LAW",
            }
            .into(),
            document_id,
            title: record.title.clone(),
            organization: record.agency.clone(),
            source_url: record.url.clone(),
            published_at: record.published.clone(),
            collected_at: record.checked_at.clone(),
            document_type: if kind == "행정규칙" {
                DocumentType::Rule
            } else if record.title.ends_with(" 시행령") {
                DocumentType::Decree
            } else {
                DocumentType::Law
            },
            version,
            change_type,
            content_ref,
            content_hash: String::new(),
            promulgation_number: record.number.clone(),
            law_id: record.law_id.clone(),
        };
        self.import(
            event,
            pack.topic,
            record.effective.clone(),
            pack.summary.clone(),
            pack.criteria.clone(),
            Some(due),
        )?;
        self.check_limits()
    }

    fn import(
        &mut self,
        event: KpickEvent,
        topic: Topic,
        effective: String,
        summary: String,
        criteria: Vec<Criterion>,
        review_due: Option<String>,
    ) -> DomainResult {
        let workspace = &mut self.workspace;
        let document_id = event.document_id.clone();
        let version = event.version;
        if let Some(index) = workspace
            .policies
            .iter()
            .position(|policy| policy.event.document_id == document_id)
        {
            let old = &workspace.policies[index];
            if event.change_type == ChangeType::Created
                || event.version <= old.event.version
                || old.event.change_type == ChangeType::Deleted
            {
                return Err("기존 문서에는 증가한 판본의 수정 또는 삭제만 등록할 수 있습니다");
            }
            if old.event.change_type != ChangeType::Deleted
                && event.change_type == ChangeType::Updated
                && !event.content_hash.is_empty()
                && event.content_hash == old.event.content_hash
            {
                return Err("기존 판본과 동일한 콘텐츠 해시입니다");
            }
            if old.previous.len() >= 100 {
                return Err("문서 판본 보관 한도 초과");
            }
            let mut previous = old.previous.clone();
            previous.push(old.event.clone());
            let mut history = old.history.clone();
            history.push(PolicyHistory {
                version: old.event.version,
                summary: old.summary.clone(),
                effective: old.effective.clone(),
                criteria: old.criteria.clone(),
            });
            let mut historical = old.clone();
            historical.previous.clear();
            historical.history.clear();
            self.archived_policies.push(historical);
            workspace.policies[index] = Policy {
                event,
                topic,
                effective,
                summary,
                criteria,
                review_due,
                previous,
                history,
            };
            let archived = &mut self.archived_reviews;
            let services = &workspace.services;
            workspace.reviews.retain(|review| {
                if review.document == document_id {
                    if let Some(service) =
                        services.iter().find(|service| service.id == review.service)
                    {
                        archived.push(ArchivedReview {
                            review: review.clone(),
                            service: service.clone(),
                            archived_at: today(),
                        });
                    }
                    false
                } else {
                    true
                }
            });
        } else {
            if workspace.policies.len() >= 100 {
                return Err("정책 등록 한도 초과");
            }
            if event.change_type != ChangeType::Created {
                return Err("새 문서는 신규 표본으로 등록해야 합니다");
            }
            workspace.policies.push(Policy {
                event,
                topic,
                effective,
                summary,
                criteria,
                review_due,
                previous: vec![],
                history: vec![],
            });
        }
        self.reconcile()?;
        let mut activity = Activity::new(ActivityKind::Import, document_id);
        activity.version = Some(version);
        self.workspace.activities.insert(0, activity);
        Ok(())
    }

    fn reconcile(&mut self) -> DomainResult {
        let workspace = &mut self.workspace;
        let mut current: HashSet<_> = workspace
            .reviews
            .iter()
            .map(|review| {
                (
                    review.service.clone(),
                    review.document.clone(),
                    review.criterion.clone(),
                )
            })
            .collect();
        let mut sequence = workspace
            .reviews
            .iter()
            .map(|review| review.id.as_str())
            .chain(
                self.archived_reviews
                    .iter()
                    .map(|record| record.review.id.as_str()),
            )
            .filter_map(|id| id.strip_prefix("REV-")?.parse::<u32>().ok())
            .max()
            .unwrap_or(0);
        for policy in &workspace.policies {
            if policy.event.change_type == ChangeType::Deleted {
                continue;
            }
            for criterion in &policy.criteria {
                for service in &workspace.services {
                    if !service.matches(criterion.tag)
                        || !current.insert((
                            service.id.clone(),
                            policy.event.document_id.clone(),
                            criterion.id.clone(),
                        ))
                    {
                        continue;
                    }
                    sequence = sequence
                        .checked_add(1)
                        .filter(|value| *value <= 99_999_999)
                        .ok_or("식별자 한도 초과")?;
                    workspace.reviews.push(Review {
                        id: format!("REV-{sequence:03}"),
                        service: service.id.clone(),
                        document: policy.event.document_id.clone(),
                        criterion: criterion.id.clone(),
                        version: policy.event.version,
                        team: service.team,
                        due: policy
                            .review_due
                            .clone()
                            .unwrap_or_else(|| policy.effective.clone()),
                        stage: Stage::Todo,
                        evidence: vec![],
                    });
                }
            }
        }
        Ok(())
    }

    fn set_review(&mut self, id: String, team: Team, due: String, stage: Stage) -> DomainResult {
        if !valid_id(&id, "REV-") || !valid_date(&due) {
            return Err("검토 항목 ID와 기한을 확인하세요");
        }
        let workspace = &mut self.workspace;
        let review = workspace
            .reviews
            .iter_mut()
            .find(|review| review.id == id)
            .ok_or("현재 검토 항목을 찾을 수 없습니다")?;
        if stage == Stage::Done && review.evidence.is_empty() {
            return Err("검토를 완료하려면 현재 판본의 증적 메타데이터가 필요합니다");
        }
        review.stage = stage;
        review.team = team;
        review.due = due;
        let mut activity = Activity::new(ActivityKind::Review, id);
        activity.stage = Some(stage);
        activity.version = Some(review.version);
        workspace.activities.insert(0, activity);
        Ok(())
    }

    fn add_evidence(&mut self, id: String, kind: EvidenceKind) -> DomainResult {
        if !valid_id(&id, "REV-") {
            return Err("검토 항목 ID를 확인하세요");
        }
        let workspace = &mut self.workspace;
        let records = workspace
            .reviews
            .iter()
            .chain(self.archived_reviews.iter().map(|record| &record.review));
        let evidence_id = next_id(
            "EVD-",
            records.flat_map(|review| review.evidence.iter().map(|evidence| evidence.id.as_str())),
        )?;
        let review = workspace
            .reviews
            .iter_mut()
            .find(|review| review.id == id)
            .ok_or("현재 검토 항목을 찾을 수 없습니다")?;
        if review.evidence.len() >= 20 {
            return Err("검토 항목당 증적 등록 한도 초과");
        }
        review.evidence.push(Evidence {
            id: evidence_id.clone(),
            kind,
            date: today(),
        });
        let mut activity = Activity::new(ActivityKind::Evidence, id);
        activity.evidence = Some(evidence_id);
        activity.version = Some(review.version);
        workspace.activities.insert(0, activity);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> Snapshot {
        serde_json::from_str(include_str!("../../data/seed.json")).unwrap()
    }

    fn update_event(snapshot: &Snapshot, change_type: ChangeType) -> KpickEvent {
        let old = &snapshot.workspace.policies[0].event;
        let version = old.version + 1;
        KpickEvent {
            change_type,
            version,
            content_ref: format!("sample://{}/{version}", old.document_id),
            content_hash: "b".repeat(64),
            ..old.clone()
        }
    }

    #[test]
    fn seed_has_complete_tag_matching_and_valid_metadata() {
        let mut snapshot = fixture();
        let ws = &snapshot.workspace;
        for policy in &ws.policies {
            validate_policy(
                &policy.event,
                &policy.effective,
                &policy.summary,
                &policy.criteria,
            )
            .unwrap();
        }
        for service in &ws.services {
            validate_service(&service.name, &service.tags).unwrap();
        }
        for review in &ws.reviews {
            assert!(valid_id(&review.id, "REV-"));
            assert!(valid_date(&review.due));
            assert!(review.stage != Stage::Done || !review.evidence.is_empty());
            let service = ws.services.iter().find(|s| s.id == review.service).unwrap();
            let policy = ws
                .policies
                .iter()
                .find(|p| p.event.document_id == review.document)
                .unwrap();
            let criterion = policy
                .criteria
                .iter()
                .find(|c| c.id == review.criterion)
                .unwrap();
            assert!(service.tags.contains(&criterion.tag));
            assert_eq!(policy.event.version, review.version);
        }
        let count = ws.reviews.len();
        snapshot.reconcile().unwrap();
        assert_eq!(snapshot.workspace.reviews.len(), count);
    }

    #[test]
    fn service_change_archives_previous_reviews_and_rematches() {
        let mut snap = fixture();
        let service = snap.workspace.services[0].clone();
        let old_ids: HashSet<_> = snap
            .workspace
            .reviews
            .iter()
            .filter(|r| r.service == service.id)
            .map(|r| r.id.clone())
            .collect();
        snap.apply(Action::Service {
            id: Some(service.id.clone()),
            name: service.name,
            team: service.team,
            tags: vec![Tag::Public],
        })
        .unwrap();
        assert_eq!(snap.archived_reviews.len(), old_ids.len());
        assert!(
            snap.workspace
                .reviews
                .iter()
                .filter(|r| r.service == service.id)
                .all(|r| {
                    r.stage == Stage::Todo && r.evidence.is_empty() && !old_ids.contains(&r.id)
                })
        );
        let expected = snap
            .workspace
            .policies
            .iter()
            .flat_map(|p| p.criteria.iter())
            .filter(|c| c.tag == Tag::Public)
            .count();
        assert_eq!(
            snap.workspace
                .reviews
                .iter()
                .filter(|r| r.service == service.id)
                .count(),
            expected
        );
    }

    #[test]
    fn display_edits_keep_reviews_and_reject_duplicate_names() {
        let mut snapshot = fixture();
        let service = snapshot.workspace.services[0].clone();
        let same_reviews = serde_json::to_value(&snapshot.workspace.reviews).unwrap();
        let other_name = snapshot.workspace.services[1].name.clone();
        assert!(
            snapshot
                .apply(Action::Service {
                    id: Some(service.id.clone()),
                    name: other_name,
                    team: service.team,
                    tags: service.tags.clone()
                })
                .is_err()
        );
        snapshot
            .apply(Action::Service {
                id: Some(service.id),
                name: "이름 변경 모의 서비스".into(),
                team: Team::Operations,
                tags: service.tags.into_iter().rev().collect(),
            })
            .unwrap();
        assert_eq!(
            serde_json::to_value(&snapshot.workspace.reviews).unwrap(),
            same_reviews
        );
        assert!(snapshot.archived_reviews.is_empty());
    }

    #[test]
    fn update_preserves_old_versions_and_resets_review_then_deletion_removes_review() {
        let mut snapshot = fixture();
        let old = snapshot.workspace.policies[0].clone();
        let doc = old.event.document_id.clone();
        let count = snapshot
            .workspace
            .reviews
            .iter()
            .filter(|r| r.document == doc)
            .count();
        let old_ids: HashSet<_> = snapshot
            .workspace
            .reviews
            .iter()
            .filter(|r| r.document == doc)
            .map(|r| r.id.clone())
            .collect();
        let event = update_event(&snapshot, ChangeType::Updated);
        snapshot
            .apply(Action::Import {
                event: Box::new(event.clone()),
                topic: old.topic,
                effective: old.effective.clone(),
                summary: old.summary.clone(),
                criteria: old.criteria.clone(),
            })
            .unwrap();
        assert_eq!(
            snapshot.workspace.policies[0]
                .previous
                .last()
                .unwrap()
                .version,
            old.event.version
        );
        assert_eq!(
            snapshot.workspace.policies[0]
                .history
                .last()
                .unwrap()
                .summary,
            old.summary
        );
        assert_eq!(
            snapshot
                .workspace
                .reviews
                .iter()
                .filter(|r| r.document == doc)
                .count(),
            count
        );
        assert!(
            snapshot
                .workspace
                .reviews
                .iter()
                .filter(|r| r.document == doc)
                .all(|r| {
                    r.stage == Stage::Todo && r.evidence.is_empty() && !old_ids.contains(&r.id)
                })
        );
        assert_eq!(snapshot.archived_reviews.len(), count);
        assert!(
            snapshot
                .apply(Action::Import {
                    event: Box::new(event),
                    topic: old.topic,
                    effective: old.effective.clone(),
                    summary: old.summary.clone(),
                    criteria: old.criteria
                })
                .is_err()
        );
        snapshot
            .apply(Action::Import {
                event: Box::new(update_event(&snapshot, ChangeType::Deleted)),
                topic: old.topic,
                effective: old.effective,
                summary: "합성 정책 삭제".into(),
                criteria: vec![],
            })
            .unwrap();
        assert_eq!(
            snapshot
                .workspace
                .reviews
                .iter()
                .filter(|r| r.document == doc)
                .count(),
            0
        );
        assert_eq!(snapshot.archived_reviews.len(), count * 2);
    }

    #[test]
    fn completion_requires_evidence_and_unknown_metadata_is_rejected() {
        let mut snapshot = fixture();
        let review = snapshot
            .workspace
            .reviews
            .iter()
            .find(|r| r.evidence.is_empty())
            .unwrap()
            .clone();
        assert!(
            snapshot
                .apply(Action::Review {
                    id: review.id.clone(),
                    team: review.team,
                    due: review.due.clone(),
                    stage: Stage::Done
                })
                .is_err()
        );
        snapshot
            .apply(Action::Evidence {
                id: review.id.clone(),
                kind: EvidenceKind::Record,
            })
            .unwrap();
        snapshot
            .apply(Action::Review {
                id: review.id,
                team: review.team,
                due: review.due,
                stage: Stage::Done,
            })
            .unwrap();
        assert!(
            serde_json::from_str::<Action>(
                r#"{"type":"evidence","id":"REV-001","kind":"record","raw":"private"}"#
            )
            .is_err()
        );
        let mut event = update_event(&snapshot, ChangeType::Updated);
        event.source_url = "https://real.example/private".into();
        let old = snapshot.workspace.policies[0].clone();
        assert!(
            snapshot
                .apply(Action::Import {
                    event: Box::new(event),
                    topic: old.topic,
                    effective: old.effective,
                    summary: old.summary,
                    criteria: old.criteria
                })
                .is_err()
        );
    }
}
