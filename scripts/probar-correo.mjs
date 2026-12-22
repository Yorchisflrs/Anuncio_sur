import {pathToFileURL} from 'node:url';
import {defaultConfig} from '../backend/src/config.mjs';
import {sendMail,mailFailureCode} from '../backend/src/mail.mjs';

export async function testMail(args,config=defaultConfig){
 const index=args.indexOf('--to'),to=index>=0?args[index+1]:'';
 if(!args.includes('--confirmar-envio'))throw new Error('Añade --confirmar-envio para autorizar un único correo de prueba.');
 if(!to||!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(to))throw new Error('Indica tu correo con --to CORREO.');
 const testing=args.includes('--prueba-resend');
 const settings=testing?{...config,mailFrom:'AvisoSur <onboarding@resend.dev>',mailAllowTestSender:true}:config;
 const result=await sendMail(settings,{to,subject:'Prueba de correo · AvisoSur',text:'Este es el correo de prueba que solicitaste para comprobar la conexión de AvisoSur con Resend. No cambia tu contraseña ni tus datos.',html:'<p>La conexión de <strong>AvisoSur con Resend</strong> funciona.</p><p>Este correo de prueba no cambia tu contraseña ni tus datos.</p>'});
 return {estado:'aceptado_por_resend',id:result.id,alcance:testing?'prueba_con_el_correo_de_tu_cuenta':'remitente_configurado',nota:'La aceptación de Resend no confirma que el mensaje haya llegado a la bandeja de entrada.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{console.log(JSON.stringify(await testMail(process.argv.slice(2)),null,2));}
 catch(error){console.error(mailFailureCode(error)+': '+error.message);process.exitCode=1;}
}
