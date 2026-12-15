import {useState} from 'react';
import {FlaskConical,LogOut} from 'lucide-react';
import {useAuth} from '../context/AuthContext';
import {errorMessage} from '../services/api';
import '../admin-demo.css';

export function AdminDemoNotice(){
 const {logout}=useAuth();const [busy,setBusy]=useState(false),[error,setError]=useState('');
 return <aside className="admin-demo-notice" aria-label="Entorno de demostración"><div className="container"><FlaskConical size={24}/><div><strong>Modo demo de administración</strong><p>Anuncios y pagos ficticios. Tus cambios solo afectan a esta sesión.</p>{error&&<p role="alert">{error}</p>}</div><button type="button" className="button button-outline" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{await logout();}catch(e){setError(errorMessage(e));setBusy(false);}}}><LogOut size={17}/>{busy?'Saliendo…':'Salir de la demo'}</button></div></aside>;
}
