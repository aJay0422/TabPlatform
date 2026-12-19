"""Original 4-bar exercise, stereo stems and synthetic TAB pages."""
from pathlib import Path
import json, wave
import numpy as np
import cv2

root = Path('public/demo')
root.mkdir(exist_ok=True, parents=True)
notes = [(3,5),(3,7),(2,5),(2,8),(1,5),(2,8),(2,5),(3,7),
         (4,7),(3,5),(3,7),(2,5),(2,6),(2,5),(3,7),(3,5)]
(root/'notes.json').write_text(json.dumps(notes))
sr = 44100
guitar = np.zeros(sr*9)
bass = guitar.copy()
pluck = guitar.copy()
rng = np.random.default_rng(7)
t = np.arange(sr//2)/sr
for i,(s,fret) in enumerate(notes):
    start = sr+i*len(t)
    freq = 440*2**(([64,59,55,50,45,40][s-1]+fret-69)/12)
    # Karplus-Strong style feedback with low-pass damping
    delay = round(sr/freq+.5)
    buf = np.zeros(len(t))
    buf[:delay] = rng.uniform(-.5,.5,delay)
    for k in range(delay,len(buf)):
        buf[k] = .495*(buf[k-delay]+buf[k-delay+1])
    pluck[start:start+len(t)] = buf*np.minimum(1,(.5-t)*100)
    for track,hz in [(guitar,freq),(bass,[110,82.407,87.307,98][i//4])]:
        env = (1-np.exp(-900*t))*np.exp(-7*t)*np.minimum(1,(.5-t)*200)
        track[start:start+len(t)] = .24*env*sum(np.sin(2*np.pi*t*hz*k)/k for k in range(1,7))
for name,y in [('lead',guitar),('bass',bass),('mix',guitar+bass),('pluck',pluck)]:
    with wave.open(str(root/(name+'.wav')),'wb') as w:
        w.setparams((2,2,sr,0,'NONE','NONE'))
        w.writeframes(np.repeat((y*32767).astype('<i2'),2).tobytes())

def glyph(d):
    img = np.full((30,24),255,np.uint8)
    cv2.putText(img,str(d),(3,24),0,.9,0,2,cv2.LINE_AA)
    return img

if __name__ == '__main__':
    import time
    for page in range(2):
        img = np.full((300,960),255,np.uint8)
        for row in range(6):
            cv2.line(img,(40,60+row*36),(920,60+row*36),0,1)
        for col,(s,d) in enumerate(notes[8*page:8*page+8]):
            y,x = 24+36*s,90+110*col
            img[y-15:y+15,x-12:x+12] = glyph(d)
        for quality in ['clear','low','tilt','fixed']:
            name = f'{quality}-{page}.jpg'
            a = img if quality=='clear' else cv2.resize(img,None,fx=.35,fy=.35)
            if quality in ('tilt','fixed'):
                a=cv2.warpAffine(img,cv2.getRotationMatrix2D((480,150),4,1),(960,300),borderValue=255)
            cv2.imwrite(str(root/name),a,[1,95 if quality=='clear' else 40])
            a = cv2.resize(cv2.imread(str(root/name),0),(960,300))
            tic = time.perf_counter()
            if quality=='fixed':
                lines=cv2.HoughLinesP(cv2.Canny(a,50,150),1,np.pi/1800,60,minLineLength=90,maxLineGap=32)
                if lines is not None:
                    x,y,u,v=lines[:,0].T
                    angle=np.median(np.degrees(np.arctan2(v-y,u-x)))
                    a=cv2.warpAffine(a,cv2.getRotationMatrix2D((480,150),angle,1),(960,300),borderValue=255)
            hits = []
            for d in range(10):
                mat = cv2.matchTemplate(a,glyph(d),cv2.TM_CCOEFF_NORMED)
                for y,x in zip(*np.where((mat==cv2.dilate(mat,np.ones((15,15),np.uint8))) & (mat>.70))):
                    hits.append((mat[y,x],x+12,round((y+15-24)/36),d))
            found = {}
            for _,x,s,d in sorted(hits,reverse=True):
                found.setdefault((round((x-90)/110),s),d)
            correct = sum(found.get((i,s))==d for i,(s,d) in enumerate(notes[page*8:page*8+8]))
            print(name,correct,'/8, extra or wrong',len(found)-correct,round((time.perf_counter()-tic)*1000),'ms')
