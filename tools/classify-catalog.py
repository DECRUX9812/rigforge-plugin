"""Optional online build step. Send only public directory metadata to TypeSafe Jev."""
import json
import os
from pathlib import Path
import urllib.request

root = Path(__file__).resolve().parents[1] / 'standalone'
rows = json.loads((root / 'catalog.json').read_text()) + json.loads((root / 'components.json').read_text())
criteria = {
    'Mechanical': 'Machine elements, bearings, enclosures, fasteners and fabricated parts.',
    'Electrical': 'Power distribution, protection, breakers, panel, cable and switchgear.',
    'Electronics': 'Electronic components, semiconductors and ECAD footprints.',
    'Automation': 'Industrial controls, robots, pneumatic devices and motion hardware.',
    'General': 'Cross-industry CAD model directory with no primary specialty.',
}
out = {}
for start in range(0, len(rows), 8):
    batch = rows[start:start+8]
    state = {f'p{i}': {k: row[k] for k in ('name','tags','formats')} for i, row in enumerate(batch)}
    questions = {key: {'type': 'choice', 'criteria': criteria,
                      'instructions': f'Choose the best catalog discipline for {key} only, based on the provider and its tags.'}
                 for key in state}
    req = urllib.request.Request('https://api.typesafe.ai/v1/systemone',
        data=json.dumps({'model': 'jev-latest', 'state':state, 'questions':questions}).encode(),
        headers={'Authorization': 'Bearer '+os.environ['TYPESAFE_API_KEY'], 'Content-Type':'application/json'})
    with urllib.request.urlopen(req, timeout=30) as response:
        result = json.load(response)
    for i, row in enumerate(batch):
        answer = result['answers'][f'p{i}']
        if answer['choice'] not in criteria:
            raise ValueError('Unrecognized category')
        out[row['url']] = {'model': result['model'], 'label': answer['choice'],
                           'confidence': round(answer['confidence'],3)}
    print('Labeled',len(out),'of',len(rows))
(root/'labels.json').write_text(json.dumps(out, indent=2)+'\n')
