import dart from '../data/dart-annual.json' with {type:'json'}
import { parsePublicDisclosures } from './disclosures.ts'

// Use the same latest corrections and published review date as CompanyAnalysis.
// One annual filing can supply both consolidated and separate statements.
export function disclosureSummary(today=dart.checked) {
  const rows=parsePublicDisclosures(dart,today)
  return {
    companies:new Set(rows.map(row=>row.companyId)).size,
    reports:new Set(rows.map(row=>row.receipt)).size,
    statements:rows.length,
    checked:dart.checked,
  }
}
