import test from 'node:test';import assert from 'node:assert/strict';
import {sendMail,mailReady,MailProviderError} from '../src/mail.mjs';
import {testMail} from '../../scripts/probar-correo.mjs';
const config={mailApiKey:'clave-ficticia-no-utilizable',mailFrom:'AvisoSur <seguridad@avisosur-test.invalid>'};
const message={to:'persona@avisosur-test.invalid',subject:'Prueba',text:'Texto de prueba',html:'<p>Prueba</p>'};

test('Resend espera aceptación y envía destinatario, texto y HTML desde el servidor',async()=>{
 let captured;
 const result=await sendMail({...config,mailRequest:async(url,options)=>{captured={url,options};await new Promise(r=>setTimeout(r,15));return Response.json({id:'mensaje-ficticio'});}},message);
 assert.equal(result.id,'mensaje-ficticio');assert.equal(result.estado,'aceptado');assert.equal(captured.url,'https://api.resend.com/emails');
 assert.equal(captured.options.headers.Authorization,'Bearer '+config.mailApiKey);assert.deepEqual(JSON.parse(captured.options.body),{from:config.mailFrom,to:[message.to],subject:message.subject,text:message.text,html:message.html});
});
test('Onboarding no habilita la recuperación general y requiere una prueba explícita',async()=>{
 let calls=0;const settings={...config,mailFrom:'AvisoSur <onboarding@resend.dev>',mailRequest:async()=>{calls++;return Response.json({id:'prueba-ficticia'});}};
 assert.equal(mailReady(settings),false);await assert.rejects(sendMail(settings,message),e=>e.code==='MAIL_TEST_SENDER');assert.equal(calls,0);
 assert.equal((await sendMail({...settings,mailAllowTestSender:true},message)).id,'prueba-ficticia');assert.equal(calls,1);assert.equal(mailReady(config),true);
});
test('Una clave o remitente vacío no inicia solicitudes a Resend',async()=>{
 let calls=0;const request=async()=>{calls++;return Response.json({id:'no-debe-enviarse'});};
 for(const empty of [{mailApiKey:''},{mailFrom:''}]){const settings={...config,...empty,mailRequest:request};assert.equal(mailReady(settings),false);await assert.rejects(sendMail(settings,message),e=>e.code==='MAIL_NOT_CONFIGURED');}
 assert.equal(calls,0);
});
test('Errores HTTP no se confunden con aceptación ni reflejan datos del proveedor',async()=>{
 const privateText='NO_REFLEJAR_CLAVE_CORREO_O_ENLACE';
 for(const status of [400,401,403,429,500])await assert.rejects(sendMail({...config,mailRequest:async()=>Response.json({message:privateText},{status})},message),e=>e instanceof MailProviderError&&e.status===status&&e.code==='RESEND_HTTP_'+status&&!e.message.includes(privateText));
});
test('Fallos de red o respuestas sin ID no simulan un correo aceptado',async()=>{
 await assert.rejects(sendMail({...config,mailRequest:async()=>{throw new Error('no publicar este detalle');}},message),e=>e.code==='MAIL_NETWORK_ERROR'&&!e.message.includes('no publicar'));
 await assert.rejects(sendMail({...config,mailRequest:async()=>Response.json({})},message),e=>e.code==='MAIL_INVALID_RESPONSE');
});
test('La prueba exige destinatario y confirmación; onboarding no cambia el remitente de producción',async()=>{
 let calls=0,payload;const settings={...config,mailRequest:async(_url,options)=>{calls++;payload=JSON.parse(options.body);return Response.json({id:'mensaje-demo'});}};
 await assert.rejects(testMail(['--to',message.to],settings));await assert.rejects(testMail(['--confirmar-envio'],settings));assert.equal(calls,0);
 const result=await testMail(['--to',message.to,'--prueba-resend','--confirmar-envio'],settings);assert.equal(payload.from,'AvisoSur <onboarding@resend.dev>');assert.equal(payload.to[0],message.to);assert.equal(settings.mailFrom,config.mailFrom);assert.equal(result.estado,'aceptado_por_resend');assert.equal(calls,1);
});
