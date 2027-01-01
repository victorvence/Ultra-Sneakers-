"""Create fast 32×32 RGB565 descriptors from the store's public reference images.
Usage: python scripts/build-photo-fingerprints.py /path/to/refs.json web/visual-search/index.json web/visual-search/fast-index-v2.json
The references JSON contains id, url and local preprocessed rgb path, with the original
image at the same path ending .img. Preserve original product photography.
"""
import base64, json, pathlib, sys
import numpy as np
from PIL import Image, ImageOps
refs_path,index_path,output_path=sys.argv[1:]
refs=json.load(open(refs_path)); idx=json.load(open(index_path))
semantic={(r['id'],r['url']):r for r in idx['refs']}
out=[]
for r in refs:
 try:
  p=pathlib.Path(r['rgb']).with_suffix('.img')
  img=ImageOps.exif_transpose(Image.open(p)).convert('RGB').resize((32,32),Image.Resampling.BILINEAR)
  a=np.asarray(img,dtype=np.float32)/255
  v=np.rint(a*np.array([31,63,31])).astype(np.uint16)
  packed=((v[:,:,0]<<11)|(v[:,:,1]<<5)|v[:,:,2]).astype('<u2').tobytes()
  out.append({'id':r['id'],'url':r['url'],'p':base64.b64encode(packed).decode('ascii')})
 except Exception as e:print('Skipped unusable public photo:',r.get('name'),str(e))
if not out:raise Exception('No valid references')
with open(output_path,'w') as f:json.dump({'version':'photo-fingerprint-v2','model':idx['model'],'refs':out},f,separators=(',',':'))
print('Fast references:',len(out))
