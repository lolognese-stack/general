# Une los dos canales (QR y Kapso) por cliente. Uso: python3 -I preparar.py chats.json.gz salida_dir [fichas.json]
# Con fichas.json escribe solo los clientes con mensajes posteriores al "hasta_ts" guardado en cada ficha.
import gzip,json,sys,os,datetime as D
d=json.load(gzip.open(sys.argv[1])); out=sys.argv[2]; os.makedirs(out,exist_ok=True)
fich=json.load(open(sys.argv[3]))['clientes'] if len(sys.argv)>3 else None
suf=lambda n:''.join(c for c in str(n or '') if c.isdigit())[-9:]
EQ={'125755180','996989580','930299443'}
def ts(s):
    t=D.datetime.fromisoformat(s.replace('Z','+00:00').replace(' ','T'))
    return int((t if t.tzinfo else t.replace(tzinfo=D.timezone.utc)).timestamp())
f=lambda t:D.datetime.fromtimestamp(t-10800,D.timezone.utc).strftime('%d/%m %H:%M')  # hora argentina
L={l['id']:l for l in d['leads'] or []}
C={}
for c in d['chats']:
    k=suf(c['numero']) or c['jid']
    if k in EQ: continue
    x=C.setdefault(k,{'k':k,'chat':c,'m':[]})
    for i,m in d['mensajes'].get(c['jid'],{}).items():
        if m['tipo']=='sistema' or m['borrado']: continue
        q='BOT' if m['enviado_por']=='IA' else 'NOS' if m['de_mi'] else 'CLI'
        x['m'].append([m['ts'],q,m['tipo'],(m['texto'] or m['media_nombre'] or '').strip(),'qr'])
K={c['id']:c for c in d['kapso_chats'] or []}
for m in d['kapso'] or []:
    kc=K.get(m['conversacion_id']); k=suf(kc and kc['wa_id'])
    if not k or k in EQ or m['autor']=='sistema': continue
    x=C.setdefault(k,{'k':k,'chat':None,'m':[]}); x['kc']=kc
    t=ts(m['creado_en']); q='CLI' if m['direccion']=='in' else 'BOT' if m['autor']=='ia' else 'NOS'
    tx=(m['texto'] or '').strip()
    if m['transcripcion']: tx='[transcripción] '+m['transcripcion']
    dup=next((e for e in x['m'] if e[4]=='qr' and abs(e[0]-t)<600 and (e[1]=='CLI')==(q=='CLI') and (e[3]==tx or (not tx) or (m['tipo'] not in('text','texto') and abs(e[0]-t)<60))),None)
    if dup:
        if q=='BOT': dup[1]='BOT'
        if m['transcripcion']: dup[3]=tx
    else: x['m'].append([t,q,m['tipo'],tx,'kapso'])
now=d['exportado_en']/1000
res=[]
for k,x in C.items():
    x['m'].sort(key=lambda e:e[0]); c=x['chat'] or {}; kc=x.get('kc') or {}
    lid=c.get('lead_id') or kc.get('lead_id'); l=L.get(lid) or {}
    x['lead']=lid; x['nombre']=l.get('nombre') or c.get('nombre') or kc.get('nombre') or c.get('numero') or k
    x['ult']=x['m'][-1][0] if x['m'] else c.get('ultimo_ts') or 0
    if not x['m']: continue
    if fich is not None and x['ult']<=fich.get(k,{}).get('hasta_ts',0): continue
    extra=[]
    for t,cols in(('pedidos','id nombre fecha_inicio fecha_fin pasajeros estado creado_en propuesta_en'),('propuestas','slug estado publicada_en aceptada_en ia_pendiente'),('ventas','nro producto_nombre fecha_inicio estado')):
        for r in d[t] or []:
            if lid and r.get('lead_id')==lid: extra.append(t[:-1]+' '+' '.join(str(r.get(z)) for z in cols.split()))
    for p in d['pendientes'] or []:
        if p['jid']==c.get('jid'): extra.append('FALTA COTIZAR anotado: '+p['texto'])
    ult_nos=max([m[0] for m in x['m'] if m[1]=='NOS'],default=0)
    sin=[m for m in x['m'] if m[1]=='CLI' and m[0]>ult_nos]
    corte=fich.get(k,{}).get('hasta_ts',0) if fich is not None else 0
    s=f"### {x['nombre']} | clave {k} | tel {c.get('numero') or kc.get('wa_id') or '?'} | lead {lid} etapa={l.get('etapa')} calif={l.get('ia_calificacion')} | asignado={c.get('asignado_a')} archivado={c.get('archivado')} necesita={c.get('necesita')} | sin respuesta de persona: {len(sin)}\n"
    s+=''.join('  * '+e+'\n' for e in extra)
    for t,q,tp,tx,_ in x['m'][-60:] if corte else x['m']:
        s+=f"{'NUEVO ' if corte and t>corte else ''}{f(t)} {q}{'' if tp in('texto','text') else ' ['+tp+']'}: {' '.join(tx.split())[:1600 if q=='CLI' else 330]}\n"
    res.append((x['ult'],s,k))
res.sort(reverse=True)
open(out+'/clientes.md','w').write('\n'.join(r[1] for r in res)); json.dump({r[2]:r[0] for r in res},open(out+'/hasta.json','w'))
print('exportado',f(now),'clientes con mensajes',len(res),'de',len(C),'| bytes',sum(len(r[1]) for r in res),'| ultimo entrante',f(max(m[0] for x in C.values() for m in x['m'] if m[1]=='CLI')))
# Lo que el equipo tildó en el CRM (chat_tareas, migración 111) y lo que sigue abierto.
t=d.get('chat_tareas')
if t is None: print('SIN DATOS de chat_tareas: no se sabe qué se tildó en el CRM')
else:
    json.dump(t,open(out+'/tareas-crm.json','w'),ensure_ascii=False)
    for x in t:
        if x['hecha_en'] and not x['cerrada_en']: print('TILDADA',x['clave'],x['hecha_por'] or '',f(x['hecha_en']/1000))
    print('abiertas en el CRM',sum(1 for x in t if not x['hecha_en'] and not x['cerrada_en']))
