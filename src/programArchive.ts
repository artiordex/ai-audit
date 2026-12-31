import type { Notice } from './company.ts'
import records from '../data/kpick-programs.json' with {type:'json'}

// The web build supplies the same interface from its already checked snapshot
// and defers older editions. Node and the workspace have a complete archive.
export const programRecords=records as Notice[]
export const previousCount:number=0
export const loadPrevious=async():Promise<Notice[]>=>[]
