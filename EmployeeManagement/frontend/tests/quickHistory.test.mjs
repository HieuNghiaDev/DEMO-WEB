import assert from 'node:assert/strict'
import test from 'node:test'
import {resolve} from 'node:path'
import {loadTypeScript} from './helpers/loadTypeScript.mjs'

test('Quick History selects Drive folder IDs, carries provider cursors and saves no client-supplied root/author',async()=>{
  const calls=[]
  const transport={get:async(...args)=>{calls.push(['get',...args]);return {data:{clients:[{id:'folder_123',name:'H-001 QA'}],next_page_token:'next'}}},post:async(...args)=>{calls.push(['post',...args]);return {data:{entry:{id:1,drive_folder_id:'folder_123'}}}}}
  const {quickHistoryApi,driveHistoryCustomerPath}=loadTypeScript(resolve('src/features/quick-history/api.ts'),new Map([[resolve('src/services/api.ts'),transport]]))
  const {signal}=new AbortController()
  const choices=await quickHistoryApi.driveClients('H-001',signal,'cursor')
  assert.equal(choices.clients[0].id,'folder_123')
  assert.equal(calls[0][1],'/quick-history/drive-clients')
  assert.deepEqual(calls[0][2].params,{q:'H-001',page_token:'cursor'})
  const payload={request_key:'stable-key',drive_folder_id:'folder_123',client_name:'H-001 QA',occurred_at:'2026-12-01T10:00:00Z',content:'QA note'}
  await quickHistoryApi.create(payload)
  assert.deepEqual(calls[1][2],payload)
  assert.equal(driveHistoryCustomerPath({drive_folder_id:'folder_123'}),'/drive-workspace-v2?folder=folder_123')
  assert.equal(driveHistoryCustomerPath({drive_folder_id:null}),null)
  for(const id of ['../outside','javascript:alert(1)','x&root=outside']) assert.equal(driveHistoryCustomerPath({drive_folder_id:id}),null)
})

test('customer directory loads each provider page once and filters typing locally without further requests',async()=>{
  const {filterDriveCustomers,loadDriveCustomerDirectory}=loadTypeScript(resolve('src/features/quick-history/customerDirectory.ts'))
  const calls=[],updates=[]
  const {signal}=new AbortController()
  await loadDriveCustomerDirectory(async cursor=>{
    calls.push(cursor)
    return cursor ? {clients:[{id:'later',name:'Ｒ-０４８ BUI QUOC TOAN'}, {id:'first',name:'H-001 QA'}],next_page_token:null}
      : {clients:[{id:'first',name:'H-001 QA'}],next_page_token:'next'}
  },signal,(clients,complete)=>updates.push({clients,complete}))
  assert.deepEqual(calls,[undefined,'next'])
  assert.equal(updates.at(-1).clients.length,2)
  assert.deepEqual(updates.map(update=>update.complete),[false,true])
  const clients=updates.at(-1).clients
  for(const term of ['R','R-0','r-048','toan']) assert.equal(filterDriveCustomers(clients,term)[0].id,'later')
  assert.equal(filterDriveCustomers(clients,'H-001')[0].id,'first')
  assert.equal(calls.length,2)
})

test('directory cancellation and repeated provider cursors cannot loop or publish a stale response',async()=>{
  const {loadDriveCustomerDirectory}=loadTypeScript(resolve('src/features/quick-history/customerDirectory.ts'))
  const controller=new AbortController(); let published=0
  await loadDriveCustomerDirectory(async()=>{controller.abort();return {clients:[{id:'old',name:'Old'}],next_page_token:null}},controller.signal,()=>published++)
  assert.equal(published,0)
  await assert.rejects(loadDriveCustomerDirectory(async()=>({clients:[],next_page_token:'same'}),new AbortController().signal,()=>{}),/Repeated/)
})
