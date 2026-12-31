import assert from 'node:assert/strict'
import test from 'node:test'
import { validPassword } from '../src/accountPassword.ts'

test('all sign-in forms count Unicode scalar values using the server limits',()=>{
  for(const character of ['가','A','🗓']){
    for(const size of [0,11,12,13,64,65,127,128,129,256]){
      assert.equal(validPassword(character.repeat(size)),size>=12&&size<=128)
    }
  }
  assert.ok(validPassword('가'.repeat(10)+'🗓 '))
  assert.ok(!validPassword('가'.repeat(11)+'\ud800'))
})
