// 全車種を実際に鳴らして、音量・割れ・主な音の高さ・回転の動きを確かめる
const fs=require('fs');const src=['1_vehicles','3_engine'].map(f=>fs.readFileSync(__dirname+'/../src/'+f+'.js','utf8')).join('\n');
const {VEHICLES,EngineCore}=new Function(src+';return{VEHICLES,EngineCore}')();const SR=48000;
const wav=(p,d)=>{const b=Buffer.alloc(44+d.length*2);b.write('RIFF',0);b.writeUInt32LE(36+d.length*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(SR,24);b.writeUInt32LE(SR*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(d.length*2,40);d.forEach((x,i)=>b.writeInt16LE(Math.max(-32767,Math.min(32767,x*32767))|0,44+i*2));fs.writeFileSync(p,b)};
// 耳の感じ方に近い重み（200Hz未満を弱める。スマホのスピーカーも同じ傾向）
const loud=d=>{let a=0,px=0,s=0;const k=1/(1+2*Math.PI*220/SR);for(const x of d){a=k*(a+x-px);px=x;s+=a*a}return 10*Math.log10(s/d.length+1e-12)};
if(process.argv[2])fs.mkdirSync(process.argv[2],{recursive:true});let bad=0;
for(const v of VEHICLES){const e=new EngineCore(SR);e.set(v);e.key(true);const run=(sec,thr)=>{e.thr=thr;const o=new Float32Array(Math.round(sec*SR/128)*128);const rp=[];for(let i=0;i<o.length;i+=128){e.render(o.subarray(i,i+128),128);rp.push(e.rpm)}return{o,rp}};
 const a=run(3.5,0),idl=run(1.5,0),h=run(3,.5),z=run(3,0),u=run(1.6,1),l=run(1,1),p0=e.pops,d=run(3,0);const all=[a,idl,h,u,l,d].flatMap(q=>Array.from(q.o));
 const tr=u.rp.findIndex(r=>r>v.red*.95)*128/SR,peak=all.reduce((m,x)=>Math.max(m,Math.abs(x)),0),idleR=idl.rp.reduce((x,y)=>x+y)/idl.rp.length,mid=h.rp.at(-1);
 const ds=d.rp.findIndex(r=>r<Math.max(v.idle*1.2,v.red*.06))*128/SR;const nan=all.some(x=>!isFinite(x));if(nan||peak>1)bad++;
 const t=process.hrtime.bigint();run(2,.7);const cpu=Number(process.hrtime.bigint()-t)/2e7;
 console.log(v.id.padEnd(10),'idle',Math.round(idleR),'/',v.idle,'half',Math.round(mid),'up',tr.toFixed(2),'dn',ds.toFixed(2),'dB idle',loud(idl.o).toFixed(1),'half',loud(h.o.slice(SR)).toFixed(1),'top',loud(l.o).toFixed(1),'peak',peak.toFixed(2),'pops',e.pops-p0,'cpu%',cpu.toFixed(1),nan?'NaN!':'');
 if(process.argv[2])wav(process.argv[2]+'/'+v.id+'.wav',all)}
for(const v of VEHICLES.filter(v=>v.siren)){const e=new EngineCore(SR);e.set(v);const run=sec=>{const o=new Float32Array(Math.round(sec*SR/128)*128);for(let i=0;i<o.length;i+=128)e.render(o.subarray(i,i+128),128);return o};
 e.siren=1;const a=run(7);e.key(true);e.thr=1;run(2);const b=run(5);e.thr=0;e.key(false);e.siren=0;run(4);const c=run(.5);const pk=b.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
 if(process.argv[2])wav(process.argv[2]+'/siren-'+v.id+'.wav',Array.from(a).concat(Array.from(b)));const good=loud(a)>-22&&pk<1&&c.every(x=>x===0);if(!good)bad++;console.log(good?'ok':'NG','サイレン',v.id,'dB だけ',loud(a).toFixed(1),'全開といっしょ',loud(b).toFixed(1),'peak',pk.toFixed(2),'止めたら無音',c.every(x=>x===0))}
process.exit(bad?1:0)
