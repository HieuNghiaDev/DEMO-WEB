import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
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
  const Dialog=loadTypeScript(feature('DriveWorkspaceDialog.tsx'),new Map([[resolve('src/components/ui'),ui],[feature('api.ts'),{}]])).default
  const item={id:'original',name:'R-45_原本.txt',version:'7',mimeType:'text/plain'}
  const render=dialog=>renderToStaticMarkup(React.createElement(Dialog,{dialog,onClose(){},onSaved(){}}))
  assert.match(render({action:'rename',item}),/value="R-45_原本.txt"/)
  assert.match(render({action:'trash',item}),/完全には削除されません/)
  assert.match(render({action:'replace',item,text:'日本語・tiếng Việt'}),/日本語・tiếng Việt/)
  assert.match(render({action:'replace',item,text:'x'}),/更新前のファイルの版も保存されます/)
  assert.match(render({action:'create_client',item}),/顧客コード（自動採番）/)
})

test('customer form validates basic data, normalizes kana and leaves reference allocation to the server',()=>{
  const {driveClientErrors,normalizeKana}=loadTypeScript(feature('clientFields.ts'))
  const types=[{prefix:'R',name:'労災'},{prefix:'KT',name:'交通事故'}]
  const draft={client_name:'QA TRAN',client_name_kana:'ちゃん ちー くおん',client_address:'大阪府（架空）',case_prefix:'R'}
  assert.deepEqual(driveClientErrors(draft,types),{})
  assert.equal(normalizeKana(draft.client_name_kana),'チャン チー クオン')
  assert.equal(normalizeKana('ﾁｬﾝ'),'チャン')
  assert.equal(Object.keys(driveClientErrors({client_name:'',client_name_kana:'latin',client_address:'',case_prefix:'XX'},types)).length,4)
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
