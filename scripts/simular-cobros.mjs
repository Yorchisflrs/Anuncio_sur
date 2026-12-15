/** Crea solo constancias etiquetadas, sin cobros, órdenes del proveedor ni cambios de vigencia. */
import {defaultConfig} from '../backend/src/config.mjs';
import {openDatabase} from '../backend/src/database.mjs';
import {migrateImprovements} from '../backend/src/improvements-schema.mjs';
import {createPaymentSimulations} from '../backend/src/publication-control.mjs';
const args=process.argv.slice(2),value=k=>args[args.indexOf(k)+1];
if(!args.includes('--confirmar-simulacion')||!args.includes('--admin')||!args.includes('--importe'))throw new Error('Usa --admin CORREO --importe 5 --confirmar-simulacion. No registra dinero real.');
const db=await openDatabase(defaultConfig);
try{
  await migrateImprovements(db);
  const actor=await db.get("SELECT id,rol FROM usuarios WHERE correo=? AND rol='admin'",value('--admin'));
  const result=await createPaymentSimulations(db,actor,{importe:value('--importe'),confirmarSimulacion:true,todosPublicados:true});
  console.log(JSON.stringify({tipo:'SIMULACION_SIN_DINERO',...result},null,2));
}finally{await db.close();}
