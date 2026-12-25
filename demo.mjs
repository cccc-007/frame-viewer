// Original pixel art for the bundled WebP. Regenerate with node demo.mjs (requires FFmpeg).
import {spawnSync} from 'node:child_process'
const size = 128
const ink = '291c32', brown = '7b3029', shade = 'c74625', rust = 'ee6026', orange = 'ff8b32', gold = 'ffbc54'
const ivory = 'fff6d9', white = 'fffdf0', peach = 'ffc589', rose = 'ff8870'
const green = '21c4a2', dark = '0c606c', light = '62f6c5', navy = '163747'
let pixels, dx=0, dy=0
const color = hex => parseInt('ff'+hex,16)
function dot(x,y,c) {
  x = Math.round(x+dx); y = Math.round(y+dy)
  if (x>=0 && y>=0 && x<size && y<size) pixels[y*size+x] = color(c)
}
function box(c,x,y,w,h) {
  for(let i=0;i<w;i++) for(let j=0;j<h;j++) dot(x+i,y+j,c)
}
function oval(c,x,y,w,h) {
  for(let j=-h;j<=h;j++) {
    let r=Math.round(w*Math.sqrt(1-j*j/h/h))
    box(c,x-r,y+j,2*r+1,1)
  }
}
function poly(c,...p) {
  const ys=p.filter((_,i)=>i%2)
  for(let y=Math.min(...ys);y<Math.max(...ys);y++) {
    const xs=[]
    for(let i=0;i<p.length;i+=2) {
      const k=(i+2)%p.length, a=p[i+1], b=p[k+1]
      if((a<=y&&b>y)||(b<=y&&a>y)) xs.push(p[i]+(y-a)*(p[k]-p[i])/(b-a))
    }
    xs.sort((a,b)=>a-b)
    for(let i=0;i<xs.length;i+=2) box(c,Math.round(xs[i]),y,Math.round(xs[i+1])-Math.round(xs[i]),1)
  }
}
// Separate one-pixel outlines for overlapping shapes
function layer(draw,outline=ink) {
  const back=pixels
  pixels=new Uint32Array(size*size)
  draw()
  const sprite=pixels
  pixels=back
  sprite.forEach((p,i)=>{if(p) for(let o of [1,-1,size,-size]) pixels[i+o]=color(outline)})
  sprite.forEach((p,i)=>{if(p) pixels[i]=p})
}
function frame(index) {
  const t=2*Math.PI*index/60, wave=(n=1,phase=0)=>Math.sin(n*t+phase)
  const bob=Math.round(wave(2)*1.4), wag=Math.round(wave()*6)
  pixels=new Uint32Array(size*size)
  oval('141624',62,102,41,4)
  oval(ink,64,101,34,3)
  // tail
  layer(()=>{
    const a=wag,b=Math.round(wave(1,1)*4)
    poly(shade,65,95,49,101,30,98,18,91,12,82,11,73,14,63+b,20,51+b,18,45+a,26,47+a,37,54+a,42,65,45,76,54,81)
    poly(rust,52,95,36,97,22,91,14,82,11,71,18,56+b,21,49+a,36,54+a,42,67,44,79,50,83)
    poly(orange,39,85,32,87,35,90,24,87,18,80,15,71,22,54+a,37,55+a,42,67,44,79)
    poly(peach,11,74,14,63+b,20,51+b,18,45+a,27,47+a,37,54+a,41,63,42,72,36,67,35,72,29,68,22,72,22,68,16,76,16,72,12,78)
    poly(ivory,13,71,16,62+b,21,52+b,18,45+a,27,47+a,37,54+a,41,62+b,41,67,34,62+b,34,66+b,28,63+b,22,68,22,64,18,68,18,64)
    poly(white,19,45+a,29,48+a,37,54+a,39,60+a,31,56+a,32,59+a,24,55+a)
    box(gold,22,76,2,2);box(gold,26,79,4,2)
  })
  // body
  layer(()=>{
    oval(shade,61,82,21,18)
    oval(rust,63,78,20,18)
    poly(orange,43,76,56,57,78,62,81,78,78,94,61,96,63,88,55,78,49,75)
    poly(peach,59,66,83,65,85,82,79,93,63,94,58,78)
    poly(ivory,62,71,81,68,82,83,77,91,64,92,65,86)
    poly(white,66,75,78,76,72,85)
  })
  layer(()=>{
    oval(rust,50,88,11,10)
    oval(orange,50,86,9,8)
    oval(gold,48,82,4,2)
    oval('452435',56,98,7,3)
    box(brown,54,96,7,2)
    box(ink,58,99,1,2)
  },brown)
  for(let x of [76,60]) layer(()=>{
    poly(x===76?rust:orange,x-2,82,x+7,84,x+6,95,x+8,100,x+4,102,x,101)
    poly(shade,x-2,82,x+2,89,x+3,97,x,96)
    poly('452435',x-1,92,x+2,94,x+4,93,x+6,93,x+6,96,x+9,98,x+8,101,x+1,102,x-1,99)
    box(brown,x+2,96,4,2)
    box(ink,x+5,99,1,3)
  })
  dy=bob
  // silk scarf and trailing ends
  const e=Math.round(wave(2,1)*3)
  layer(()=>{
    poly(dark,57,70,45,73+e,39,78+e,35,77+e,37,81+e,43,82+e,51,76+e,58,75)
    poly(green,54,72,46,73+e,40,79+e,36,78+e,41,81+e,49,75+e)
    poly(dark,57,72,46,73,39,68+e,31,67+e,27,69+e,30,64+e,26,61+e,35,60+e,45,64,55,64)
    poly(green,54,69,45,70,38,66+e,31,65+e,27,67+e,30,64+e,26,61+e,35,60+e,45,64,54,64)
    poly(light,27,61+e,35,60+e,45,64,50,65,44,66,34,62+e)
    box(ivory,33,62+e,2,4)
  },navy)
  layer(()=>{
    poly(dark,51,60,84,59,85,70,81,76,72,79,55,74,50,70)
    poly(green,51,60,84,59,84,70,74,76,59,73,53,70)
    poly(light,56,68,70,70,82,67,80,71,70,73,58,71)
    box(dark,52,68,4,4)
  },navy)
  layer(()=>{
    oval('cf702f',72,77,4,4);oval(gold,72,76,4,3)
    box(white,70,74,3,2);box(brown,71,78,3,1)
  })
  // ears
  dx=Math.round(wave(1,2))
  const twitch = index===8 || index===11 ? 2 : index===9 || index===10 ? 4 : 0
  for(const s of [-1,1]) layer(()=>{
    const x=s<0?46-twitch:92, y=s<0?20+twitch:19
    const ear=(c,...pts)=>poly(c,...pts.map((v,i)=>i%2 ? y+v : x+s*v))
    ear(shade,-19,17,-10,6,-3,0,1,0,4,9,5,25,3,32,-16,27)
    ear(orange,-17,17,-10,6,-3,0,1,0,3,9,3,24,-8,23)
    ear('492436',-10,6,-3,0,1,0,4,9,4,14,-1,7,-4,9)
    ear(brown,-13,18,-6,10,-1,8,1,20,0,26)
    ear(rose,-12,18,-5,12,-2,11,0,21,-2,25)
    ear(peach,-12,18,-7,16,-8,20,-3,17,-4,24)
  })
  layer(()=>{
    poly(rust,44,46,51,38,58,34,62,33,59,30,68,32,73,30,72,33,80,34,89,39,94,44,96,49,100,51,97,53,102,57,96,58,98,61,89,65,82,68,70,69,57,68,46,64,39,60,42,58,36,56,42,52,40,50)
    poly(orange,45,46,51,38,60,34,62,33,59,30,68,32,73,30,72,33,80,34,89,39,94,44,96,49,96,56,83,60,71,57,55,60,42,53)
    poly(gold,50,41,58,35,64,34,62,32,69,34,78,34,85,38,78,37,68,38,66,37,58,39,58,41)
    poly(peach,36,56,45,53,52,54,56,56,61,54,71,56,78,53,88,56,95,53,102,57,96,58,98,61,89,65,82,68,71,69,57,68,46,64,39,60,42,58)
    poly(ivory,37,56,46,53,52,54,56,56,61,54,71,56,78,53,88,56,95,53,101,57,92,57,95,60,85,65,76,67,60,66,48,62,43,59,47,58)
    poly(white,57,59,65,56,74,54,82,53,90,57,83,63,71,65,63,63)
    box(gold,49,47,3,2);box(gold,53,44,2,2)
    for(let x of [60,86]) {
      const closed=index>=34&&index<=37
      const squint=index===33||index===38
      box(peach,x-3,44,6,2)
      box(ivory,x-2,43,5,2)
      if(closed) {
        box(ink,x-3,53,7,2)
        box(ink,x-4,52,2,2);box(ink,x+3,52,2,2)
      } else {
        const y=squint?53:51, h=squint?2:5
        oval(ink,x,y,4,h)
        box('301c2a',x-3,y-h+1,7,h*2-1)
        box(brown,x-2,53,5,2);box('bb623b',x,54,2,1)
        if(!squint){box(white,x-2,48,3,3);box(white,x+2,52,1,1)}
      }
      box(rose,x-3+(x===60?-5:4),57,6,2)
    }
    box(ink,72,54,6,2);box(ink,73,56,4,1);box(ink,74,57,2,3)
    box(ink,71,60,3,1);box(ink,70,59,1,1)
    box(ink,76,60,3,1);box(ink,79,59,1,1)
    box(brown,73,54,2,1)
  })
  dx=dy=0
  for(const [x,y,phase,c] of [[29,33,0,gold],[103,76,1,light],[107,39,4,gold],[21,95,3,light],[76,15,1,gold],[16,42,2,light],[110,90,4,gold],[38,14,3,light]]) {
    let h=Math.round((phase===0||x===103||x===107?4:2)+wave(2,phase)*1.4), cy=y+Math.round(2*wave(1,phase))
    for(let j=-h;j<=h;j++){
      const w=Math.round(Math.pow(1-Math.abs(j)/Math.max(1,h),3)*h*0.8)
      box(c,x-w,cy+j,w*2+1,1)
    }
    if(h>3) {box(white,x,cy-1,1,3);box(white,x-1,cy,3,1)}
  }
  box(ivory, 110 + Math.round(7 * wave()), 57 + Math.round(7 * wave(1,1.6)), 2, 2)
  const shifted = new Uint32Array(size * size)
  shifted.set(pixels.subarray(0, size * (size-5)), 5 * size)
  return Buffer.from(shifted.buffer)
}
const input=Buffer.concat(Array.from({length:60},(_,i)=>frame(i)))
const result=spawnSync('ffmpeg',['-loglevel','error','-f','rawvideo','-pix_fmt','bgra','-s','128x128','-r','20','-i','pipe:0','-vf','scale=512:512:flags=neighbor','-c:v','libwebp_anim','-lossless','1','-loop','0','-y','public/fox.webp'],{input})
if(result.status!==0) throw result.error || new Error(result.stderr.toString())
