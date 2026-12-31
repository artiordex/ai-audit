// The HTML layer receives only validated identifiers, dates, enum variants and counts.
// Never include workspace free text, historical events, URLs or service names.
use super::*;
use std::collections::{BTreeMap, HashMap};

mod html;
#[cfg(test)]
mod tests;

const LIMIT: usize = 8 * 1024 * 1024;
const MAX_ROWS: usize = 10_000;
const MAX_JS_INTEGER: u64 = (1 << 53) - 1;

struct Report<'a> {
    revision: u64,
    scope: Option<&'a str>,
    services: BTreeMap<&'a str, Vec<ReportRow<'a>>>,
    policies: BTreeMap<&'a str, ReportPolicy<'a>>,
}

struct ReportPolicy<'a> {
    version: u32,
    topic: Topic,
    published: &'a str,
    effective: &'a str,
    source: &'a str,
    public_ref: Option<(&'a str, &'a str)>,
}

struct ReportRow<'a> {
    id: &'a str,
    document: &'a str,
    criterion: &'a str,
    version: u32,
    priority: Priority,
    team: Team,
    stage: Stage,
    due: &'a str,
    evidence: Vec<ReportEvidence<'a>>,
}

struct ReportEvidence<'a> {
    id: &'a str,
    kind: EvidenceKind,
    date: &'a str,
}

fn policy_metadata(policy: &Policy) -> Result<ReportPolicy<'_>, ()> {
    let e = &policy.event;
    if e.version == 0
        || !valid_date(&e.published_at)
        || !valid_date(&policy.effective)
        || policy.criteria.len() > MAX_ROWS
    {
        return Err(());
    }
    let public_ref = match e.source_id.as_str() {
        "KP-SAMPLE" if valid_id(&e.document_id, "DOC-") => None,
        "KP-LAW" | "K-REFERENCE" if valid_id(&e.document_id, "LAW-") => {
            let (kind, serial) = e
                .content_ref
                .strip_prefix("law:")
                .and_then(|s| s.split_once(':'))
                .ok_or(())?;
            if !matches!(kind, "법령" | "행정규칙")
                || serial.len() > 32
                || serial.trim_start_matches('0').is_empty()
                || !serial.bytes().all(|c| c.is_ascii_digit())
            {
                return Err(());
            }
            Some((kind, serial))
        }
        _ => return Err(()),
    };
    Ok(ReportPolicy {
        version: e.version,
        topic: policy.topic,
        published: &e.published_at,
        effective: &policy.effective,
        source: &e.source_id,
        public_ref,
    })
}

fn project<'a>(ws: &'a Workspace, scope: Option<&'a str>) -> Result<Report<'a>, ()> {
    if ws.revision > MAX_JS_INTEGER
        || ws.services.len() > MAX_ROWS
        || ws.policies.len() > MAX_ROWS
        || ws.reviews.len() > MAX_ROWS
    {
        return Err(());
    }
    let mut services = HashMap::new();
    let mut counts = HashMap::<Tag, usize>::new();
    let mut groups = BTreeMap::<&str, Vec<ReportRow>>::new();
    for s in &ws.services {
        if !valid_id(&s.id, "SVC-") || services.insert(s.id.as_str(), s).is_some() {
            return Err(());
        }
        let mut seen = HashSet::new();
        for &tag in &s.tags {
            if !seen.insert(tag) {
                return Err(());
            }
        }
        if s.matches(Tag::AiUse) {
            seen.insert(Tag::AiUse);
        }
        for tag in seen {
            *counts.entry(tag).or_default() += 1;
        }
        if scope.is_none_or(|id| id == s.id) {
            groups.insert(&s.id, Vec::new());
        }
    }
    if scope.is_some() && groups.is_empty() {
        return Err(());
    }

    // A unique, applicable review per service/document/criterion and an exact
    // count prove coverage without constructing the entire Cartesian product.
    let mut policies = BTreeMap::new();
    let mut criteria = HashMap::new();
    let mut expected = 0usize;
    for p in &ws.policies {
        let doc = p.event.document_id.as_str();
        if policies.insert(doc, policy_metadata(p)?).is_some() {
            return Err(());
        }
        for c in &p.criteria {
            if !valid_criterion_id(&c.id) || criteria.insert((doc, c.id.as_str()), (p, c)).is_some()
            {
                return Err(());
            }
            if p.event.change_type != ChangeType::Deleted {
                expected += counts.get(&c.tag).copied().unwrap_or_default();
                if expected > ws.reviews.len() {
                    return Err(());
                }
            }
        }
    }
    if expected != ws.reviews.len() {
        return Err(());
    }

    let mut used = HashSet::new();
    let mut ids = HashSet::new();
    let mut pairs = HashSet::new();
    let mut evidence_ids = HashSet::new();
    for r in &ws.reviews {
        let (p, c) = criteria
            .get(&(r.document.as_str(), r.criterion.as_str()))
            .ok_or(())?;
        let service = services.get(r.service.as_str()).ok_or(())?;
        if p.event.change_type == ChangeType::Deleted
            || p.event.version != r.version
            || !service.matches(c.tag)
            || !valid_id(&r.id, "REV-")
            || !ids.insert(&r.id)
            || !pairs.insert((&r.service, &r.document, &r.criterion))
            || !valid_date(&r.due)
            || (r.stage == Stage::Done && r.evidence.is_empty())
            || r.evidence.len() > MAX_ROWS
        {
            return Err(());
        }
        let mut evidence = Vec::with_capacity(r.evidence.len());
        for item in &r.evidence {
            if !valid_id(&item.id, "EVD-")
                || !evidence_ids.insert(&item.id)
                || !valid_date(&item.date)
            {
                return Err(());
            }
            evidence.push(ReportEvidence {
                id: &item.id,
                kind: item.kind,
                date: &item.date,
            });
        }
        // Filtering happens only after validation, including for other services.
        if let Some(rows) = groups.get_mut(r.service.as_str()) {
            used.insert(r.document.as_str());
            rows.push(ReportRow {
                id: &r.id,
                document: &r.document,
                criterion: &r.criterion,
                version: r.version,
                priority: c.priority,
                team: r.team,
                stage: r.stage,
                due: &r.due,
                evidence,
            });
        }
    }
    for rows in groups.values_mut() {
        rows.sort_unstable_by_key(|r| (r.due, r.id));
    }
    policies.retain(|doc, _| used.contains(doc));
    Ok(Report {
        revision: ws.revision,
        scope,
        services: groups,
        policies,
    })
}

fn render_at(workspace: &Workspace, service: Option<&str>, day: &str) -> Result<String, ()> {
    if !valid_date(day) {
        return Err(());
    }
    let result = html::render(&project(workspace, service)?, day)?;
    if result.len() > LIMIT {
        return Err(());
    }
    Ok(result)
}

pub(crate) fn render(workspace: &Workspace, service: Option<&str>) -> Result<String, ()> {
    render_at(workspace, service, &today())
}
