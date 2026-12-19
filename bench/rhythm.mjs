import assert from 'node:assert/strict'
import * as alpha from '@coderline/alphatab'
import {fresh,toScore,fromScore,validate} from '../public/notation.js'
import {playback,toggleTriplet} from '../public/rhythm.js'

const note=(at,len,v=5)=>({at,len,notes:{3:{v,fx:''}}})
const doc=fresh('electric','Shuffle')
doc.swing=true
const track=doc.tracks[0]
const first=[note(0,2),note(2,2),note(4,6),note(10,2),note(12,4)]
const second=[{...note(0,8),tie:true},note(8,1),note(9,1),note(10,2),note(12,4)]
track.bars=[[first],[second]]
toggleTriplet(second,8)
assert.deepEqual(playback(doc,track,0).map(e=>[e.at,e.until]),
  [[0,8],[8,12],[12,30],[30,36],[36,72],[72,76],[76,80],[80,84],[84,96]])
assert.equal(playback(doc,track,1)[0].at,0)
const score=toScore(alpha,doc)
assert.equal(score.masterBars[0].tripletFeel,alpha.model.TripletFeel.Triplet8th)
const gp=new alpha.exporter.Gp7Exporter().export(score,new alpha.Settings())
const reloaded=fromScore(alpha.importer.ScoreLoader.loadScoreFromBytes(gp))
assert.equal(reloaded.swing,true)
assert.deepEqual(reloaded.tracks[0].bars,track.bars)
const broken=structuredClone(doc)
broken.tracks[0].bars[1][0][0].notes[3].v=9
assert.throws(()=>validate(broken),/延音线/)
assert.throws(()=>toggleTriplet(first,8),/跨拍/)
second.splice(2,1)
assert.throws(()=>validate(doc))
console.log('Rhythm, swing, ties, triplets and GP7 timing passed')
