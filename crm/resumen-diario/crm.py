# Baja los chats del CRM y sube el resumen y las tareas, por /api/resumen-diario. No usa la PC.
#   python3 -I crm.py bajar chats.json.gz        mismo formato que lee preparar.py
#   python3 -I crm.py subir tareas.json
# La llave (CRM_RESUMEN_TOKEN en Cloudflare) no pasa por acá: la agrega el entorno a los pedidos a este dominio, en el encabezado x-crm-token.
import gzip, json, os, sys, urllib.error, urllib.request
URL = os.environ.get('RESUMEN_URL', 'https://crm-plantilla.pages.dev') + '/api/resumen-diario'

def pedir(cola='', cuerpo=None):
    h = {'x-crm-token': os.environ.get('RESUMEN_TOKEN', 'la-pone-el-entorno'), 'user-agent': 'luna-llena-resumen/1', 'content-type': 'application/json'}
    r = urllib.request.Request(URL + cola, data=None if cuerpo is None else json.dumps(cuerpo).encode(), headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return json.load(x)
    except urllib.error.HTTPError as e:
        sys.exit(f'ERROR {e.code}: {e.read().decode(errors="replace")[:300]}')
    except (urllib.error.URLError, TimeoutError) as e:
        sys.exit(f'ERROR sin conexión con el CRM: {e}')

def todas(parte):
    filas, desde = [], 0
    while desde is not None:
        d = pedir(f'?parte={parte}&despues={desde}'); filas += d['filas']; desde = d['sigue']
    return filas

if len(sys.argv) != 3 or sys.argv[1] not in ('bajar', 'subir'): sys.exit('uso: crm.py bajar <chats.json.gz> | subir <tareas.json>')
if sys.argv[1] == 'bajar':
    d = pedir(); d['mensajes'] = {}
    for m in todas('mensajes'):
        m.pop('rid'); d['mensajes'].setdefault(m.pop('jid'), {})[m.pop('id')] = m
    d['kapso'] = todas('kapso')
    with gzip.open(sys.argv[2], 'wt', encoding='utf-8') as f: json.dump(d, f, ensure_ascii=False)
    print('OK chats', len(d['chats']), 'mensajes', sum(map(len, d['mensajes'].values())), 'kapso', len(d['kapso']))
else:
    print('OK', pedir('', json.load(open(sys.argv[2], encoding='utf-8'))))
