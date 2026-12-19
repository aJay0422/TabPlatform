import hashlib, time, wave, subprocess
from pathlib import Path
import imageio_ffmpeg, torch, numpy as np
from demucs.pretrained import get_model
from demucs.apply import apply_model

root=Path('public/demo')
ff=imageio_ffmpeg.get_ffmpeg_exe()
subprocess.run([ff,'-loglevel','error','-y','-loop','1','-i',str(root/'clear-0.jpg'),'-i',str(root/'mix.wav'),'-t','9','-pix_fmt','yuv420p',str(root/'intro.mp4')],check=True)
model_file=Path('.models/5c90dfd2-34c22ccb.th')
assert hashlib.sha256(model_file.read_bytes()).hexdigest().startswith('34c22ccb')
def load(name):
    with wave.open(str(root/(name+'.wav'))) as w:
        return torch.from_numpy(np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').copy()).view(-1,2).T.float()/32768
import sys
lead,bass=map(load,['pluck' if '--pluck' in sys.argv else 'lead','bass'])
mix=lead+bass
device='cuda' if torch.cuda.is_available() else 'cpu'
model=get_model('5c90dfd2',repo=model_file.parent).eval()
tic=time.perf_counter()
ref=mix.mean(0)
with torch.no_grad():
    out=apply_model(model,((mix-ref.mean())/ref.std())[None],device=device,shifts=0)[0]*ref.std()+ref.mean()
g=out[model.sources.index('guitar')].cpu()
print(device,model.sources,round(time.perf_counter()-tic,2),'s',torch.cuda.max_memory_allocated()/2**20,'MiB')
print('remaining lead/bass coefficients',np.linalg.lstsq(
    np.stack([lead[0].numpy(),bass[0].numpy()],axis=1),(mix-g)[0].numpy(),rcond=None)[0])
print('guitar SDR',float(10*torch.log10(lead.square().sum()/(lead-g).square().sum())))
