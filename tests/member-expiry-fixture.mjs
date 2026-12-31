// Only for the new, empty DB owned by the test runner. The change shortens
// existing synthetic sessions. It cannot extend one or alter issuance.
import { lstat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname } from 'node:path'

export function shortDeadline(expected) {
  if(expected!==1&&expected!==2)throw Error('Unexpected fixture size')
  const seconds=Math.floor(Date.now()/1000)+90
  const sql='UPDATE kg_session SET expires_at='+seconds+' WHERE expires_at>'+seconds+
    ' AND (SELECT COUNT(*) FROM kg_session)='+expected
  return {sql,expiresAt:seconds*1000}
}

export async function shortenSQLiteFixture(file,expected){
  const directory=dirname(file)
  const pair=expected===1?['kguard-account-test-','test.sqlite']:['kguard-lifetime-','lifetime.sqlite']
  if(dirname(directory)!==tmpdir()||!basename(directory).startsWith(pair[0])||basename(file)!==pair[1]||
    !(await lstat(directory)).isDirectory()||!(await lstat(file)).isFile())throw Error('Disposable fixture required')
  const {DatabaseSync}=await import('node:sqlite')
  const db=new DatabaseSync(file)
  try{
    const {sql,expiresAt}=shortDeadline(expected)
    if(db.prepare(sql).run().changes!==expected)throw Error('Fixture sessions unavailable')
    return expiresAt
  }finally{db.close()}
}
