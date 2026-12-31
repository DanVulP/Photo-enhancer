"""Puts the editor from a commit of the public repo into res/: python3 prepare.py <repo folder> <commit>"""
import hashlib, json, os, re, shutil, subprocess, sys
repo, rev = sys.argv[1:3]; res = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'res')
git = lambda *a: subprocess.run(['git', '-C', repo, *a], check=True, capture_output=True).stdout
shutil.rmtree(res + '/site', ignore_errors=True); files = {}
for l in git('ls-tree', '-r', '-z', rev).decode().split('\0'):
    if not l: continue
    meta, p = l.split('\t'); sha = meta.split()[2]
    if re.search(r'(^|/)\.|^sw\.js$|^README', p): continue
    d = git('cat-file', 'blob', sha); assert hashlib.sha1(b'blob %d\0' % len(d) + d).hexdigest() == sha
    f = os.path.join(res, 'site', p); os.makedirs(os.path.dirname(f), exist_ok=True); open(f, 'wb').write(d); files[p] = sha
commit, date = git('log', '-1', '--format=%H %cd', '--date=format-local:%Y-%m-%dT%H:%M:%SZ', rev).decode().split()
json.dump({'commit': commit, 'date': date, 'files': files}, open(res + '/site.json', 'w')); print(commit, date, len(files))
