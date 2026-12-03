import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { loadTypeScript } from './helpers/loadTypeScript.mjs'

const feature = file => resolve(`src/features/drive-workspace/${file}`)

test('Drive v2 uses authenticated transport, exact names, cursors and stable operation keys', async () => {
  const calls = []
  const item = {id:'original',name:'R-45_09-1_原本.pdf',version:'7'}
  const transport = {
    get: async (...args) => { calls.push(['get',...args]); return {data:{item,items:[item],operations:[]}} },
    post: async (...args) => { calls.push(['post',...args]); return {data:{item,operation_id:1}} },
  }
  const {driveWorkspaceApi} = loadTypeScript(feature('api.ts'),new Map([[resolve('src/services/api.ts'),transport]]))
  const {signal} = new AbortController()
  const page = await driveWorkspaceApi.list('folder','契約',false,signal,'next')
  assert.equal(page.items[0].name,item.name)
  assert.deepEqual(calls[0][2].params,{folder_id:'folder',q:'契約',trashed:0,page_token:'next'})
  assert.equal(calls[0][2].signal,signal)
  const file = new File(['synthetic'],'原本.pdf',{type:'application/pdf'})
  await driveWorkspaceApi.mutate('replace','original','stable-key',{expected_version:'7'},file)
  await driveWorkspaceApi.mutate('replace','original','stable-key',{expected_version:'7'},file)
  for (const call of calls.slice(1)) {
    assert.equal(call[1],'/drive-workspace-v2/operations')
    const form=call[2]
    assert.equal(form.get('request_key'),'stable-key')
    assert.equal(form.get('expected_version'),'7')
    assert.equal(form.get('file').name,'原本.pdf')
    for (const field of ['root_id','user_id','parents','permissions']) assert.equal(form.has(field),false)
  }
  await driveWorkspaceApi.download('original',signal)
  assert.equal(calls[3][1],'/drive-workspace-v2/items/original/download')
  assert.equal(calls[3][2].responseType,'blob')
  await driveWorkspaceApi.history(signal,'original',20,'rename')
  assert.equal(calls[4][1],'/drive-workspace-v2/history')
  assert.deepEqual(calls[4][2].params,{item_id:'original',before_id:20,action:'rename'})
})

test('operation history shows confirmed before/after, preserves empty descriptions and never invents success',()=>{
  const {driveOperationChanges,driveOperationName,driveHistoryTime,driveOperationLocation}=loadTypeScript(feature('operationHistory.ts'))
  const entry={id:1,action:'describe',status:'completed',actor_name:'QA staff',created_at:'2026-12-01T00:01:02Z',updated_at:'2026-12-01T00:01:03Z',before:{name:'Old.pdf',description:'旧説明'},result:{item:{id:'one',name:'New.pdf',description:''}}}
  assert.deepEqual(driveOperationChanges(entry),[{label:'説明',before:'旧説明',after:'未設定'}])
  assert.deepEqual(driveOperationChanges({...entry,action:'rename'}),[{label:'名前',before:'Old.pdf',after:'New.pdf'}])
  const unknown={...entry,action:'create_folder',status:'unknown',before:{name:'Parent'},result:null}
  assert.deepEqual(driveOperationChanges(unknown),[])
  assert.equal(driveOperationName(unknown),'保存先：Parent')
  assert.match(driveHistoryTime(entry.created_at),/09:01:02/)
  const located={...entry,before:{...entry.before,ancestor_path:[{id:'root',name:'Root'},{id:'customer',name:'H-001 Customer'},{id:'sub',name:'Documents'},{id:'one',name:'Old.pdf'}]}}
  assert.equal(driveOperationLocation(located),'Root / H-001 Customer / Documents')
  assert.equal(driveOperationLocation({...located,action:'upload'}),'Root / H-001 Customer / Documents / Old.pdf')
  const {DriveHistoryEntry}=loadTypeScript(feature('DriveOperationHistory.tsx'),new Map([[resolve('src/components/ui'),{}],[feature('api.ts'),{}]]))
  const markup=renderToStaticMarkup(React.createElement(DriveHistoryEntry,{operation:entry}))
  assert.match(markup,/QA staff/)
  assert.match(markup,/変更前/)
  assert.match(markup,/変更後/)
  assert.match(markup,/旧説明/)
  const pendingMarkup=renderToStaticMarkup(React.createElement(DriveHistoryEntry,{operation:unknown}))
  assert.match(pendingMarkup,/結果未確認/)
  assert.doesNotMatch(pendingMarkup,/Driveに反映済み|変更後/)
})

test('Drive links are restricted to actual Google Drive file/folder locations',()=>{
  const {safeDriveUrl}=loadTypeScript(feature('api.ts'),new Map([[resolve('src/services/api.ts'),{}]]))
  assert.equal(safeDriveUrl('https://drive.google.com/drive/folders/R45'), 'https://drive.google.com/drive/folders/R45')
  assert.ok(safeDriveUrl('https://drive.google.com/file/d/file_id/view'))
  for (const url of ['javascript:alert(1)','https://drive.google.com.evil.test/file/d/a/view','https://user:password@drive.google.com/drive/folders/a','https://drive.google.com:8443/drive/folders/a','https://drive.google.com/other','http://drive.google.com/drive/folders/a']) assert.equal(safeDriveUrl(url),null)
})

test('Drive errors do not expose SQL, bearer credentials or backend paths',()=>{
  const {driveError}=loadTypeScript(feature('api.ts'),new Map([[resolve('src/services/api.ts'),{}]]))
  for (const message of ['SQLSTATE secret','Bearer private','access_token=private','client_secret=private','/app/storage/private']) {
    assert.doesNotMatch(driveError({response:{status:500,data:{message}}}),/SQLSTATE|Bearer|access_token|client_secret|\/app\//)
  }
  assert.match(driveError({response:{status:409,data:{message:'Drive上でファイルが変更されました。再読み込みしてください。'}}}),/ファイルが変更されました/)
})

test('editing dialogs keep original name, explain trash/revision semantics and accept UTF-8 editing',()=>{
  const ui={Button:({children,...props})=>React.createElement('button',{type:'button',disabled:props.disabled},children),ModalShell:({title,children,footer})=>React.createElement('section',{'aria-label':title},children,footer)}
  const Dialog=loadTypeScript(feature('DriveWorkspaceDialog.tsx'),new Map([[resolve('src/components/ui'),ui],[feature('api.ts'),{}],[resolve('src/features/authentication/authentication.css'),{}]])).default
  const item={id:'original',name:'R-45_原本.txt',version:'7',mimeType:'text/plain'}
  const render=dialog=>renderToStaticMarkup(React.createElement(MemoryRouter,null,React.createElement(Dialog,{dialog,onClose(){},onSaved(){}})))
  assert.match(render({action:'rename',item}),/value="R-45_原本.txt"/)
  assert.match(render({action:'trash',item}),/完全には削除されません/)
  assert.match(render({action:'replace',item,text:'日本語・tiếng Việt'}),/日本語・tiếng Việt/)
  assert.match(render({action:'replace',item,text:'x'}),/更新前のファイルの版も保存されます/)
  assert.match(render({action:'create_client',item}),/顧客コード（変更可）/)
  assert.match(render({action:'create_client',item}),/案件メモ・対応状況/)
  const customerFolder={id:'c1',name:'グエン（大阪・在留申請）・Z1',is_folder:true,case_category:{prefix:'Z',name:'在留申請',reference:'Z1'},description:'氏名：NGUYEN\n住所：大阪\n申請準備中',customer_info:{client_name:'NGUYEN',client_name_kana:'グエン',client_region:'大阪',client_address:'大阪',case_prefix:'Z',memo:'申請準備中'}}
  const describeHtml=render({action:'describe',item:customerFolder})
  assert.match(describeHtml,/申請準備中/)
  assert.doesNotMatch(describeHtml,/氏名：NGUYEN/)
})

test('customer form validates basic data, normalizes kana and leaves reference allocation to the server',()=>{
  const {driveClientErrors,normalizeKana}=loadTypeScript(feature('clientFields.ts'))
  const types=[{prefix:'R',name:'労災'},{prefix:'KT',name:'交通事故'}]
  const draft={client_name:'QA TRAN',client_name_kana:'ちゃん ちー くおん',client_address:'大阪府（架空）',case_prefix:'R'}
  assert.deepEqual(driveClientErrors(draft,types),{})
  assert.equal(normalizeKana(draft.client_name_kana),'チャン チー クオン')
  assert.equal(normalizeKana('ﾁｬﾝ'),'チャン')
  assert.deepEqual(driveClientErrors({...draft,client_reference:'R-007'},types),{})
  for (const code of ['R0','KT2','R1000000000','bad']) assert.ok(driveClientErrors({...draft,client_reference:code},types).client_reference)
  assert.equal(Object.keys(driveClientErrors({client_name:'',client_name_kana:'latin',client_address:'',case_prefix:'XX'},types)).length,4)
})

test('reference preview uses authenticated read-only transport and preserves cancellation and requested code',async()=>{
  const calls=[]
  const transport={get:async (...args)=>{calls.push(args);return {data:{reference:'R49',available:true,suggested_reference:'R49'}}}}
  const {driveWorkspaceApi}=loadTypeScript(feature('api.ts'),new Map([[resolve('src/services/api.ts'),transport]]))
  const {signal}=new AbortController()
  assert.equal((await driveWorkspaceApi.clientReference('R',undefined,signal)).reference,'R49')
  await driveWorkspaceApi.clientReference('R','R-007',signal)
  assert.equal(calls[0][0],'/drive-workspace-v2/client-reference')
  assert.deepEqual(calls[0][1].params,{case_prefix:'R'})
  assert.deepEqual(calls[1][1].params,{case_prefix:'R',client_reference:'R-007'})
  assert.equal(calls[1][1].signal,signal)
})

test('only a confirmed pre-write code collision unlocks the create form; uncertain failures preserve the request',async()=>{
  for (const failure of [
    {response:{status:409,data:{code:'drive_reference_unavailable'}}},
    {response:{status:409,data:{code:'other'}}},
    {response:{status:503,data:{}}},
  ]) {
    const draft={client_name:'QA CLIENT',client_name_kana:'テスト',client_address:'大阪府（架空）',case_prefix:'R',client_reference:'R60'}
    const values=['old-key','','','',undefined,false,'',false,draft,{},true]
    const updates=[]
    let index=0
    const react={...React,useState:()=>{const current=index++;return [values[current],value=>updates.push([current,value])]},useRef:()=>({current:null})}
    const calls=[]
    const Dialog=loadTypeScript(feature('DriveWorkspaceDialog.tsx'),new Map([
      ['react',react],[resolve('src/components/ui'),{}],
      [resolve('src/features/authentication/authentication.css'),{}],
      [feature('api.ts'),{driveError:()=> 'Safe failure',driveWorkspaceApi:{mutate:async(...args)=>{calls.push(args);throw failure}}}],
    ])).default
    const tree=Dialog({dialog:{action:'create_client',item:{id:'root',name:'Root'}},onClose(){},onSaved(){throw Error('Unexpected success')},caseTypes:[{prefix:'R',name:'労災'}]})
    tree.props.footer.props.children[1].props.onClick()
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(calls.length,1)
    assert.equal(calls[0][2],'old-key')
    assert.equal(calls[0][3].client_reference,'R60')
    const collision=failure.response.data.code==='drive_reference_unavailable'
    assert.equal(updates.some(([state,value])=>state===7 && value===false),collision)
    assert.equal(updates.some(([state])=>state===0),collision)
    assert.equal(updates.some(([state,value])=>state===7 && value===true),true)
  }
})

test('trash sends OTP only in the body of the exact mutation, and result checks do not resend it',async()=>{
  const calls=[]
  const transport={get:async(...args)=>{calls.push(['get',...args]);return {data:{enabled:true}}},post:async(...args)=>{calls.push(['post',...args]);return {data:{item:{id:'one'},operation_id:1}}}}
  const {driveWorkspaceApi}=loadTypeScript(feature('api.ts'),new Map([[resolve('src/services/api.ts'),transport]]))
  const {signal}=new AbortController()
  assert.equal((await driveWorkspaceApi.mfaSettings(signal)).enabled,true)
  assert.equal(calls[0][1],'/mfa/settings')
  await driveWorkspaceApi.mutate('trash','one','stable-key',{expected_version:'4'},undefined,'001234')
  await driveWorkspaceApi.mutate('trash','one','stable-key',{expected_version:'4'})
  assert.equal(calls[1][1],'/drive-workspace-v2/operations')
  assert.equal(calls[1][2].get('otp'),'001234')
  assert.equal(calls[1][2].get('target_id'),'one')
  assert.equal(calls[2][2].has('otp'),false)
  assert.equal(calls[2][2].get('request_key'),'stable-key')
})

test('trash verification shows setup for unenrolled accounts, six code slots for enrolled accounts and no code on reconciliation',()=>{
  for(const status of ['enabled','disabled','error','loading']) {
    let state=0
    const react={...React,useState:()=>[state++===0?status:0,()=>{}],useEffect:()=>{}}
    const Verification=loadTypeScript(feature('DriveTrashVerification.tsx'),new Map([
      ['react',react],[feature('api.ts'),{}],[resolve('src/features/authentication/authentication.css'),{}],
    ])).default
    const render=reconciling=>renderToStaticMarkup(React.createElement(MemoryRouter,null,React.createElement(Verification,{value:'',onChange(){},onReady(){},disabled:false,reconciling})))
    const html=render(false)
    assert.match(html,/href="\/system\/mfa"/)
    if(status==='enabled') {assert.match(html,/inputMode="numeric"/);assert.match(html,/認証コード（6桁）/);assert.match(html,/pattern="\[0-9\]\{6\}"/)}
    else assert.doesNotMatch(html,/id="drive-trash-otp"/)
    if(status==='disabled') assert.match(html,/二段階認証が未設定/)
    assert.doesNotMatch(render(true),/id="drive-trash-otp"/)
  }
})

test('trash dialog clears code after submission, unlocks only a rejected OTP and keeps uncertain requests frozen',async()=>{
  for(const [attempted,failure] of [[false,{response:{status:422,data:{code:'drive_trash_otp_invalid'}}}],[false,{response:{status:503,data:{}}}],[true,{response:{status:503,data:{}}}]]) {
    const values=['same-key','','','',undefined,false,'',attempted,{}, {},false,'001234',true]
    const updates=[];let index=0;const calls=[]
    const react={...React,useState:()=>{const current=index++;return [values[current],value=>updates.push([current,value])]},useRef:()=>({current:null})}
    const Dialog=loadTypeScript(feature('DriveWorkspaceDialog.tsx'),new Map([
      ['react',react],[resolve('src/components/ui'),{}],[resolve('src/features/authentication/authentication.css'),{}],
      [feature('api.ts'),{driveError:()=> 'Safe error',driveWorkspaceApi:{mutate:async(...args)=>{calls.push(args);throw failure}}}],
    ])).default
    const tree=Dialog({dialog:{action:'trash',item:{id:'target',name:'Target.pdf',version:'3'}},onClose(){},onSaved(){throw Error('Unexpected success')}})
    tree.props.footer.props.children[1].props.onClick()
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(calls.length,1)
    assert.equal(calls[0][2],'same-key')
    assert.equal(calls[0][5],attempted?undefined:'001234')
    assert.equal(updates.some(([state,value])=>state===11 && value===''),true)
    assert.equal(updates.some(([state,value])=>state===7 && value===false),failure.response.status===422)
    assert.equal(updates.some(([state])=>state===0),false)
  }
})

test('customer edit submits the selected case type, and an uncertain retry keeps the exact original request', async () => {
  const previousAnimationFrame = globalThis.requestAnimationFrame
  globalThis.requestAnimationFrame = () => 0
  try {
  const item = {id:'customer',version:'4',can_update_client:true,case_category:{prefix:'Z',name:'在留申請',reference:'Z1'}}
  const draft = {client_name:'QA CLIENT',client_name_kana:'ぐえん',client_address:'大阪府（架空）',case_prefix:'R'}
  for (const attempt of [null,{key:'previous-key',fields:{...draft,case_prefix:'KT',expected_version:'3'}}]) {
    const values = [item,false,0,'','',true,false,draft,{},attempt,false]
    const calls = []
    const react = {...React,useState:()=>[values.shift(),()=>{}],useRef:()=>({current:null}),useId:()=>'qa-id',useEffect:()=>{}}
    const Details = loadTypeScript(feature('DriveCustomerDetails.tsx'),new Map([
      ['react',react],
      [resolve('src/components/ui'),{}],
      [feature('driveCustomerDetails.css'),{}],
      [feature('api.ts'),{safeDriveUrl:()=>null,driveError:error=>{throw error},driveWorkspaceApi:{mutate:async (...args)=>{calls.push(args);return {item}}}}],
    ])).default
    const tree = Details({item,caseTypes:[{prefix:'Z',name:'在留申請'},{prefix:'R',name:'労災'},{prefix:'KT',name:'交通事故'}],onSaved(){},onClose(){},onDescribe(){}})
    const findForm = node => {
      if (!node || typeof node !== 'object') return null
      if (node.props?.id === 'drive-customer-edit') return node
      return React.Children.toArray(node.props?.children).map(findForm).find(Boolean)
    }
    findForm(tree).props.onSubmit({preventDefault(){}})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(calls.length,1)
    assert.equal(calls[0][0],'update_client')
    assert.equal(calls[0][1],'customer')
    assert.equal(calls[0][3].case_prefix,attempt ? 'KT' : 'R')
    assert.equal(calls[0][3].expected_version,attempt ? '3' : '4')
    if (attempt) {assert.equal(calls[0][2],attempt.key);assert.deepEqual(calls[0][3],attempt.fields)}
    else assert.equal(calls[0][3].client_name_kana,'グエン')
  }
  } finally {
    if (previousAnimationFrame) globalThis.requestAnimationFrame = previousAnimationFrame
    else delete globalThis.requestAnimationFrame
  }
})

test('customer details drawer displays separate client fields, dates, and edit capability without inventing absent data',()=>{
  const ui={Button:({children})=>React.createElement('button',null,children),IconButton:({children})=>React.createElement('button',null,children),ModalShell:({children})=>React.createElement('div',null,children)}
  const Details=loadTypeScript(feature('DriveCustomerDetails.tsx'),new Map([[resolve('src/components/ui'),ui],[feature('driveCustomerDetails.css'),{}],[feature('api.ts'),{safeDriveUrl:()=>null}]])).default
  const item={id:'folder',name:'テスト（大阪・労災）・R45',case_category:{prefix:'R',name:'労災',reference:'R45'},customer_info:{client_name:'QA CLIENT',client_name_kana:'テスト',client_region:'大阪',client_address:'大阪府（架空）',memo:'保存メモ'},createdTime:'2026-12-01T00:00:00Z',can_update_client:true}
  const render=item=>renderToStaticMarkup(React.createElement(Details,{item,caseTypes:[],onClose(){},onSaved(){},onDescribe(){}}))
  const html=render(item)
  for(const text of ['role="dialog"','aria-modal="true"','氏名','QA CLIENT','フリガナ','住所','大阪府（架空）','作成日時','09:00:00','保存メモ','基本情報を編集','編集']) assert.ok(html.includes(text),text)
  const readonly=render({...item,customer_info:null,can_update_client:false})
  assert.doesNotMatch(readonly,/>基本情報を編集</)
  assert.doesNotMatch(readonly,/>編集</)
  assert.match(readonly,/未登録/)
})

test('Drive toolbar separates search/actions from filters and exposes trash as an accessible pressed button',()=>{
  const ui={Button:({children,icon,variant,...props})=>React.createElement('button',{'data-variant':variant,'aria-pressed':props['aria-pressed']},icon,children)}
  const Toolbar=loadTypeScript(feature('DriveWorkspaceToolbar.tsx'),new Map([[resolve('src/components/ui'),ui]])).default
  const props={search:'',query:'',onSearch(){},onSubmit(){},onClear(){},casePrefix:'',onCasePrefix(){},isAtRoot:true,caseTypes:[],kind:'all',onKind(){},counts:{total:12,folders:11,files:1},ready:true,trashed:false,onTrash(){},canAdd:true,onCreate(){}}
  const render=extra=>renderToStaticMarkup(React.createElement(Toolbar,{...props,...extra}))
  const normal=render({})
  assert.match(normal,/drive-v2-toolbar-top/)
  assert.match(normal,/drive-v2-toolbar-filters has-category/)
  assert.match(normal,/data-variant="primary"[^>]*>.*?顧客を追加/)
  assert.match(normal,/aria-pressed="false"[^>]*>.*?ゴミ箱/)
  const trash=render({trashed:true})
  assert.doesNotMatch(trash,/顧客を追加|アップロード/)
  assert.match(trash,/aria-pressed="true"[^>]*>.*?ゴミ箱/)
  assert.doesNotMatch(render({canAdd:false}),/顧客を追加|アップロード/)
})

test('customer folder convention places kana first, region/type in parentheses and the customer code last',()=>{
  const {driveClientFolderPreview,driveClientRegion,driveClientErrors}=loadTypeScript(feature('clientFields.ts'))
  const draft={client_name:'TRAN CHI CUONG',client_name_kana:'ちゃん  ちー くおん',client_address:'大阪府大阪市北区1-2-3',case_prefix:'R'}
  assert.equal(driveClientFolderPreview(draft,[{prefix:'R',name:'労災'}]),'チャン チー クオン（大阪・労災）・RXXX')
  assert.equal(driveClientFolderPreview({...draft,client_reference:'R49'},[{prefix:'R',name:'労災'}]),'チャン チー クオン（大阪・労災）・R49')
  for(const [address,region] of [['東京都新宿区','東京'],['京都府京都市','京都'],['神奈川県横浜市','神奈川'],['北海道札幌市','北海道']]) assert.equal(driveClientRegion({...draft,client_address:address}),region)
  assert.ok(driveClientErrors({...draft,client_address:'Hanoi'},[{prefix:'R',name:'労災'}]).client_region)
  assert.deepEqual(driveClientErrors({...draft,client_address:'Hanoi',client_region:'ベトナム'},[{prefix:'R',name:'労災'}]),{})
})

test('Drive list pagination shows ten filtered items per page without duplicates or lost tail items',()=>{
  const {driveListPage}=loadTypeScript(feature('listPagination.ts'))
  const folders=Array.from({length:23},(_,index)=>({id:`folder-${index}`,name:`R-${index}`,is_folder:true}))
  const files=Array.from({length:3},(_,index)=>({id:`file-${index}`,name:`原本-${index}.pdf`,is_folder:false}))
  const mixed=[...files,...folders]
  const pages=[0,1,2].map(index=>driveListPage(mixed,'folders',index))
  assert.deepEqual(pages.map(page=>page.items.length),[10,10,3])
  assert.deepEqual(pages.flatMap(page=>page.items.map(item=>item.id)),folders.map(item=>item.id))
  assert.deepEqual(pages.map(page=>[page.start,page.end]),[[1,10],[11,20],[21,23]])
  assert.equal(driveListPage(mixed,'files',2).index,0)
  assert.equal(driveListPage(mixed,'files',2).items.length,3)
  assert.equal(driveListPage(mixed,'all',1).items.length,10)
  assert.equal(driveListPage([],'all',99).index,0)
  assert.equal(driveListPage([],'all',99).start,0)
})
