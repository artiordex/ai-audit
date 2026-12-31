import assert from 'node:assert/strict'

const widths=[320,390,1024,1280,1440]
const shortcuts=[
  ['/search/','지원 찾기 바로가기'],
  ['/saved/','내 보관함 바로가기'],
  ['/mentor/','AI 멘토 바로가기'],
]
const topics=['서비스 소개','자료 기준','기록 보관 안내','공식 사이트 모음']

async function focused(target){
  assert.ok(await target.evaluate(el=>{
    const box=el.getBoundingClientRect(),style=getComputedStyle(el)
    const hit=document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)
    return document.activeElement===el&&el.contains(hit)&&style.outlineStyle!=='none'&&parseFloat(style.outlineWidth)>=2
  }),'키보드 초점 또는 가려진 조작 영역')
}

// At the bottom the sticky menu must return to the gap before the footer.
// On desktop the rail may share the footer background, but never its controls.
async function layout(page,bottom){
  const checks=await page.evaluate(async bottom=>{
    const doc=document.documentElement
    window.scrollTo({top:bottom?doc.scrollHeight:0,behavior:'instant'})
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const menu=document.querySelector('.site-quick'),footer=document.querySelector('.site-footer')
    const main=document.querySelector('main').getBoundingClientRect()
    const q=menu.getBoundingClientRect(),f=footer.getBoundingClientRect()
    const links=[...menu.querySelectorAll('a')],boxes=links.map(a=>a.getBoundingClientRect())
    const controls=[...footer.querySelectorAll('button,a[href]')].filter(el=>el.getClientRects().length)
    const compact=innerWidth<1120,icons=!compact&&innerWidth<1360
    const clear=(a,b)=>a.bottom<=b.top+1||b.bottom<=a.top+1||a.right<=b.left+1||b.right<=a.left+1
    const hit=el=>{
      const b=el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))
    }
    return {
      scrolled:doc.scrollHeight>innerHeight+1&&(bottom?Math.abs(scrollY+innerHeight-doc.scrollHeight)<=1:scrollY===0),
      fit:doc.scrollWidth<=innerWidth&&q.left>=0&&q.right<=innerWidth&&f.left>=0&&f.right<=innerWidth,
      placement:compact?getComputedStyle(menu).position==='sticky'&&
        (bottom?main.bottom<=q.top+1&&q.bottom<=f.top+1:q.bottom>=innerHeight-32&&q.bottom<=innerHeight+1):
        getComputedStyle(menu).position==='fixed'&&q.left>=main.right-1&&q.top>=0&&q.bottom<=innerHeight,
      order:boxes.every((b,i)=>!i||(compact?boxes[i-1].right<=b.left+1:boxes[i-1].bottom<=b.top+1)),
      labels:links.every(a=>icons?!a.innerText.trim()&&a.querySelector('svg')?.getBoundingClientRect().width>0:
        Boolean(a.innerText.trim())),
      menu:links.every(a=>hit(a)&&a.scrollWidth<=a.clientWidth+1),
      footer:!bottom||controls.every((el,i)=>{
        const box=el.getBoundingClientRect()
        return hit(el)&&clear(box,q)&&controls.slice(0,i).every(other=>clear(box,other.getBoundingClientRect()))
      }),
    }
  },bottom)
  for(const [name,ok] of Object.entries(checks))assert.ok(ok,`푸터 ${page.viewportSize().width}px ${bottom?'하단':'상단'} ${name}`)
}

export async function verifyFooter(page,base){
  assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(base))
  const original=page.viewportSize()
  const footer=page.locator('.site-footer'),menu=page.locator('.site-quick'),links=menu.getByRole('link')
  const button=name=>footer.getByRole('button',{name,exact:true})
  async function ready(path){
    await footer.waitFor({state:'visible'})
    assert.ok(page.url()===base+path,'방문자 화면 경로')
    assert.equal(await footer.count(),1)
    assert.equal(await page.getByRole('contentinfo').count(),1)
    assert.equal(await footer.and(page.getByRole('contentinfo')).count(),1)
    assert.equal(await menu.count(),1)
    assert.ok(await menu.evaluate(el=>el.matches('nav[aria-label="빠른 메뉴"]')))
    assert.equal(await menu.and(page.getByRole('navigation',{name:'빠른 메뉴',exact:true})).count(),1)
    assert.equal(await links.count(),shortcuts.length)
    assert.ok(await menu.locator('a').evaluateAll((anchors,{shortcuts,path})=>
      anchors.length===shortcuts.length&&anchors.every((a,i)=>{
        const [href,name]=shortcuts[i]
        return a.href===location.origin+href&&(!a.target||a.target==='_self')&&!a.hasAttribute('download')&&
          a.getAttribute('aria-label')===name&&a.getAttribute('aria-current')===(href===path?'page':null)
      }),{shortcuts,path}),'빠른 메뉴 링크와 현재 위치')
    assert.ok(await page.evaluate(async()=>{
      await document.fonts.ready
      return document.documentElement.scrollWidth<=innerWidth
    }),'방문자 화면 가로 넘침')
  }
  try {
    for(const [index,width] of widths.entries()){
      await page.goto(base+'/')
      await page.setViewportSize({width,height:880})
      await ready('/')
      await layout(page,false)
      await layout(page,true)
      for(const [i,name] of topics.entries()){
        const opener=button(name)
        await opener.press('Enter')
        const dialog=page.getByRole('dialog',{name,exact:true})
        await dialog.waitFor()
        assert.ok(await dialog.evaluate(el=>el.contains(document.activeElement)&&
          [el,...el.querySelectorAll('.modal-body')].every(box=>box.scrollWidth<=box.clientWidth+1)))
        if(name==='공식 사이트 모음'){
          // Inspect destinations in place. Do not activate any outbound link.
          assert.ok(await dialog.getByRole('link').evaluateAll(anchors=>
            anchors.length===9&&new Set(anchors.map(a=>a.hostname)).size===9&&
            anchors.some(a=>a.href==='https://dart.fss.or.kr/')&&anchors.every(a=>
              a.protocol==='https:'&&a.origin!==location.origin&&!a.username&&!a.password&&
              a.target==='_blank'&&a.relList.contains('noopener')&&a.relList.contains('noreferrer'))))
        }
        if((index+i)%2)await page.keyboard.press('Escape')
        else await dialog.getByRole('button',{name:'닫기',exact:true}).press('Enter')
        await dialog.waitFor({state:'hidden'})
        await focused(opener)
      }
      await button('맨 위로').press('Enter')
      await page.waitForFunction(()=>scrollY<=1&&document.activeElement===document.querySelector('header.home-top a[aria-label="Kguard 홈"]'))
      await focused(page.locator('header.home-top').getByRole('link',{name:'Kguard 홈',exact:true}))
      for(const [i,[path]] of shortcuts.entries()){
        await links.nth(i?i-1:1).focus()
        await page.keyboard.press(i?'Tab':'Shift+Tab')
        await focused(links.nth(i))
        await page.keyboard.press('Enter')
        await page.waitForURL(base+path)
        await ready(path)
      }
      // Opening an active shortcut should not navigate away from an unfinished
      // question. While typing, the narrow layout leaves the input area clear.
      const input=page.getByRole('textbox',{name:'멘토에게 질문',exact:true})
      const question='예비창업 지원사업 준비 항목'
      await input.fill(question)
      if(width<1120)assert.ok(await menu.evaluate(el=>
        getComputedStyle(el).bottom==='auto'&&
        el.getBoundingClientRect().top>=document.activeElement.getBoundingClientRect().bottom))
      await links.last().press('Enter')
      assert.equal(await input.inputValue(),question)
      assert.ok(await page.evaluate(()=>document.activeElement===document.getElementById('main-content')))
      assert.equal(page.url(),base+'/mentor/')
    }
    return {widths,dialogs:topics.length,shortcuts:shortcuts.length,preservedInput:true}
  } finally {
    await page.setViewportSize(original)
    await page.goto(base+'/')
    await footer.waitFor({state:'visible'})
  }
}
