// Test clients have one fixed loopback destination. TLS uses the synthetic
// name only for SNI, host validation and headers, never for DNS resolution.
import http from 'node:http'
import https from 'node:https'

export const loopback='127.0.0.1'
export const domain='portal.kguard.example'
export const testHttpsOrigin='https://'+domain

export function loopbackAgent(options,ca){
  if(!ca)return new http.Agent(options)
  if(!(ca instanceof Uint8Array)||!ca.length)throw Error('시험용 인증서가 필요합니다.')
  return new https.Agent({...options,ca:Buffer.from(ca),rejectUnauthorized:true,maxCachedSessions:0})
}

export function loopbackOrigin(port,agent){
  return agent.protocol==='https:'?testHttpsOrigin:'http://'+loopback+':'+port
}

export function loopbackRequest({port,path,agent,headers,method,signal},receive){
  if(!Number.isInteger(port)||port<1||port>65535||!path.startsWith('/')||path.startsWith('//'))
    throw Error('시험용 로컬 주소를 확인하세요.')
  const options={host:loopback,port,path,method,agent,headers,signal}
  if(agent.protocol!=='https:')return http.request(options,receive)
  return https.request({...options,servername:domain,headers:{...headers,Host:domain}},response=>{
    if(response.socket.authorized&&response.socket.encrypted)receive(response)
    else response.destroy(Error('전용 시험 인증서를 확인할 수 없습니다.'))
  })
}
