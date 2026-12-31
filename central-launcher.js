'use strict';
(() => {
 const central='https://cim-conectar.lattari-maquinas.chatgpt.site/';
 const key='cim-central-launcher-v1';
 const button=document.querySelector('#open-central'),remember=document.querySelector('#remember-central'),notice=document.querySelector('#central-launch-notice');
 if(!button||!remember||!notice)return;
 const localMode=new URL(location.href).searchParams.get('local')==='1';
 let enabled=false;
 try{if(localMode)localStorage.removeItem(key);enabled=localStorage.getItem(key)==='1';}catch{}
 remember.checked=enabled;
 const open=()=>{if(!navigator.onLine){notice.textContent='El CIM central necesita internet. No registres movimientos en la copia local si ya trabajás con datos sincronizados.';return;}location.assign(central);};
 button.addEventListener('click',()=>{
  if(document.querySelector('dialog[open]')){alert('Cerrá primero el formulario antes de abrir CIM Central.');return;}
  try{if(remember.checked)localStorage.setItem(key,'1');else localStorage.removeItem(key);}catch{}
  open();
 });
 if(enabled&&!localMode){if(navigator.onLine)location.replace(central);else notice.textContent='Estás sin internet. CIM Central necesita conexión; no registres movimientos en la copia local.';}
})();
