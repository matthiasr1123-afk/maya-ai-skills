"""Read-only preflight for Run Maya. Pass a JSON array on stdin.
Each object has product (local file) and formats (ordered F numbers or V IDs).
Use local Drive only. No generation, credential access or network API calls.
"""
import csv, hashlib, json, re, subprocess, sys
from pathlib import Path

def inspect(path):
    with path.open('rb') as stream:
        digest = hashlib.file_digest(stream,'sha256').hexdigest()
    subprocess.run(['ffmpeg','-nostdin','-v','error','-xerror','-protocol_whitelist','file','-i',str(path),'-frames:v','1','-f','null','-'],check=True,timeout=25)
    return dict(path=str(path),sha256=digest)

def main():
    roots=list(Path.home().glob('Library/CloudStorage/GoogleDrive-*/My Drive/Maya Finds/MAYA_VIRAL_CREATIVE_LIBRARY'))
    if len(roots)!=1:
        raise SystemExit("Use Drive connector with the pinned folder ID")
    root=roots[0]
    with (root/'00_MASTER_INDEX/Maya-frames.csv').open(encoding='utf-8-sig') as stream:
        rows={r['Frame']:r for r in csv.DictReader(stream)}
    images={p.name:p for p in root.glob('*/V*.jpg') if p.resolve().is_relative_to(root.resolve())}
    formats={"F1":"V06-2","F2":"V01-1","F3":"V02-2","F4":"V10-3","F5":"V11-2","F6":"V24-0","F7":"V08-2","F8":"V13-3","F9":"V16-1","F10":"V18-3"}
    slots=json.load(sys.stdin)
    results=[]
    for slot in slots:
        errors=[]
        try:
            p=Path(slot['product']).expanduser().resolve(strict=True)
            if p.suffix.lower() not in ('.jpg','.jpeg','.png','.webp','.heic'):
                raise ValueError('expected product image')
            product=inspect(p)
            for fmt in slot['formats']:
                key=formats.get(fmt,fmt)
                if key in ('V02-0','V01-0') or not re.fullmatch(r'V[0-9]{2,}-[0-9]+',key):
                    errors.append('invalid reference '+key)
                    continue
                matches=[k for k in rows if k.startswith(key+'-') and k in images]
                if len(matches)!=1:
                    errors.append('missing or ambiguous '+key)
                    continue
                name=matches[0]
                for attempt in range(2):
                    try:
                        frame=inspect(images[name])
                        break
                    except (OSError,subprocess.SubprocessError) as exc:
                        errors.append(str(exc))
                else:
                    continue
                results.append(dict(status='inspect visually',product=product,frame=frame,source=rows[name],format=fmt,warnings=errors))
                break
            else:
                results.append(dict(status='hold',errors=errors))
        except (OSError,KeyError,ValueError,subprocess.SubprocessError) as exc:
            results.append(dict(status='hold',errors=[str(exc)]))
    print(json.dumps(results,indent=2))
    if not results or any(r['status']=='hold' for r in results):
        sys.exit(1)

if __name__=='__main__':
    main()

