#!/usr/bin/env python3
"""Contrathèque achat : Excel « Contrathèque » (feuilles « Version achat » + « version pour exploitation ») -> src/data/contratheque.json.
Usage : python3 script/generer_contratheque.py [classeur.xlsx]   (défaut : script/contratheque_source.xlsx)
Rattachement fournisseur -> n° du journal : `RATTACHEMENT` (nom du contrat dans l'Excel, début, en majuscules) ; vide = aucun n° trouvé.
Le CA 2025 / 2026 est calculé dans le navigateur d'après les journaux (jamais lu dans l'Excel)."""
import datetime, json, os, re, sys, warnings
warnings.filterwarnings('ignore')
import openpyxl

ici = os.path.dirname(os.path.abspath(__file__))
src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ici, 'contratheque_source.xlsx')
sc = json.load(open(os.path.join(ici, '..', 'src', 'data', 'fournisseursSousContrat.json'), encoding='utf-8'))
parlabel = {c['contrat'].upper(): c['nfr'] for c in sc['fournisseurs']}

# début du nom dans l'Excel (majuscules) -> libellé du contrat dans fournisseursSousContrat.json OU liste de n°
RATTACHEMENT = {
    'ACO': 'ACO', 'ALBANESE': 'ALBANESE', 'ANCOTECH': 'ANCOTECH', 'ARAG': 'ARAG', 'ARVAL': 'ARVAL', 'AVESCO': 'AVESCO',
    'BAISOL': [606030], 'BETON DU SALEVE': 'BETON DU SALEVE', 'BEWETEC': 'BEWETEC', 'BGO': 'BGO', 'BMRA POINT P': 'POINT P',
    'CABLOTRAC': 'CABLOTRAC', 'CANPLAST': 'CANPLAST', 'CAP ETANCHEITE': 'CAP', 'CHALLANDE': 'CHALLANDE',
    'CIMENTS VIGIER': 'VIGIER', 'COPYTREND': 'COPYTREND', 'CREABETON': 'CREABETON', 'CSP CHABLAIS': [852536, 862536, 620750],
    'DEBRUNNER': 'DEBRUNNER', 'EFCO': 'EFCO', 'ERTEC': [10360], 'FACCHINETTI': [795054, 730075],
    'FAVRE SA': 'FAVRE', 'FIRE SYSTEM': [483549, 299073084, 315956239, 217775441], 'FIXIT': 'FIXIT', 'GANAMAT': [113699912],
    'GARAGE ELEZI': [112260554], 'GETAZ': 'GETAZ', 'GH SA': 'GH', 'GONON': [177196], 'GRUYERE METAL': 'GRUYERE METAL',
    'GYGER': 'GYGER', 'HBT': 'HBT', 'HELFER': [140654], 'HG COMMERCIALE': 'HGC', 'HILTI': 'HILTI', 'HOLCIM': 'HOLCIM',
    'JAQUET': 'JAQUET (FAVRE)', 'JEROME': 'JEROME', 'JURACIME': 'JURACIME', 'LCBE': 'LCBE', 'LEUBA HIAG': 'HIAG',
    'LEVA CORBIERES': 'LEVA CORBIERES', 'LEVIAT': 'LEVIAT', 'LIAUDET PIAL': [146607785, 200295], 'LIEBHERR': 'LIEBHERR',
    'LOXAM': 'LOXAM', 'LYRECO': 'LYRECO', 'MÄGERT': [399678], 'MAX FRANK': 'MAX FRANK', 'MAXIT': 'WEBER',
    'MÜLLER-STEINAG': 'MULLER STEINAG', 'NIVELTEC': 'NIVELTEC', 'NOVAKORP': 'NOVAKORP TAMMET', 'NOVELCOUPE': 'NOVELCOUPE',
    'PFEFFERLE': 'PFEFFERLE', 'PRO BETON': 'PRO BETON', 'PROBST BETONTECHNIK': 'PROBST BETONTECHNIK', 'PROBST MAVEG': 'PROBST MAVEG',
    'PROMERKA': 'PROMERKA', 'RAMAT': 'RAMAT', 'REDROK': 'REDROK', 'REMATEC': [157771], 'RIMEBAT': 'RIMEBAT', 'SACAC': 'SACAC',
    'SCHÖCK': 'SCHÖCK', 'SIKA': 'SIKA', 'SONEPAR': 'SONEPAR', 'SOREVAL': 'SOREVAL', 'SWISSPOR': 'SWISSPOR',
    'TECHNIDALLE': [935977], 'TINGUELY': [200553], 'TOITOI': 'TOI TOI', 'TOPNET': [393046], 'VISTONA': 'VISTONA',
    'VOLARE': 'VOLARE (EX BP)', 'WACKER NEUSON': 'WACKER NEUSON', 'WOLFFKRAN': 'WOLFF',
}

def nfr_de(nom):
    n = nom.strip().upper()
    for k in sorted(RATTACHEMENT, key=len, reverse=True):
        if n.startswith(k):
            v = RATTACHEMENT[k]
            return list(v) if isinstance(v, list) else list(parlabel.get(v.upper(), []))
    return []

def date(v):
    """-> (iso 'AAAA-MM-JJ' | None, année seule | None, texte | None)"""
    if v is None: return None, None, None
    if isinstance(v, datetime.datetime):
        if v.year < 1950:  # entier « année » lu comme un numéro de série Excel (ex. 2023 -> 1905-07-14)
            n = (v - datetime.datetime(1899, 12, 30)).days
            return (None, n, None) if 1990 <= n <= 2100 else (None, None, None)
        return v.strftime('%Y-%m-%d'), None, None
    if isinstance(v, int) and 1990 <= v <= 2100: return None, v, None
    t = str(v).strip()
    if t in ('', '-', 'n/a'): return None, None, None
    return None, None, t

def txt(v):
    t = None if v is None else str(v).strip()
    return None if t in (None, '', '-', 'n/a') else t

wb = openpyxl.load_workbook(src)
a, e = wb['Version achat'], wb['version pour exploitation']
ex = {}
for r in e.iter_rows(min_row=3, values_only=True):
    if r[3]: ex[str(r[3]).strip()] = r

contrats, cur = [], None
for r in a.iter_rows(min_row=3, values_only=True):
    if r[3]:
        nom = str(r[3]).strip(); x = ex.get(nom)
        d0, an0, t0 = date(r[14]); d1, an1, t1 = date(r[15]); dd, _, td = date(r[13])
        remarque = txt(r[1]) or ''
        cur = {
            'id': len(contrats) + 1, 'nom': nom, 'nfr': sorted(set(nfr_de(nom) + ([int(r[2])] if isinstance(r[2], (int, float)) else []))),
            'refContrat': txt(r[4]), 'acheteur': (x[6] if x and x[6] else None) or txt(r[7]), 'acheteurCode': txt(r[7]),
            'famille': txt(r[8]), 'format': txt(r[9]), 'typeAccord': txt(r[10]), 'paiement': txt(r[11]),
            'reconduction': (txt(r[12]) or '').lower() or None,
            'denonciation': dd, 'denonciationTexte': td,
            'debut': d0, 'debutAnnee': an0, 'debutTexte': t0, 'fin': d1, 'finAnnee': an1, 'finTexte': t1,
            'bfa': (txt(r[16]) or '').lower() == 'oui', 'remarques': remarque,
            'lien': txt(x[11]) if x else None, 'logistique': txt(x[12]) if x else None, 'noteExploitation': txt(x[13]) if x else None,
            'aVerifier': bool(re.search(r'à vérifier|à confirmer', remarque, re.I)),
            'sansDocument': bool(re.search(r'aucun document|aucun fichier', remarque, re.I)),
            'lignesBfa': [],
        }
        contrats.append(cur)
    if cur is None: continue
    pal = [r[i] for i in range(19, 26)]; tau = [r[i] for i in range(27, 34)]
    if (txt(r[16]) or '').lower() == 'oui' or any(p is not None for p in pal):
        cur['lignesBfa'].append({
            'remarque': txt(r[17]), 'uniteSeuil': txt(r[18]), 'seuils': [p for p in pal if p is not None],
            'uniteTaux': txt(r[26]), 'taux': [t for t in tau if t is not None],
        })
vus = {}
for c in contrats:  # même n° fournisseur sur plusieurs contrats (ex. FAVRE « paniers compta » / « paniers STEP ») : CA compté une seule fois
    c['partageAvec'] = None
    for n in c['nfr']:
        if n in vus and all(m in vus for m in c['nfr']): c['partageAvec'] = vus[n]; break
    for n in c['nfr']: vus.setdefault(n, c['nom'])
json.dump({'genere': datetime.date.today().isoformat(), 'contrats': contrats},
          open(os.path.join(ici, '..', 'src', 'data', 'contratheque.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print(len(contrats), 'contrats ;', sum(1 for c in contrats if c['nfr']), 'avec n° fournisseur ;', [c['nom'] for c in contrats if not c['nfr']])
