import { droppedFiles, pathOf } from './files.js'
import { toolIcon as icon, loadImage, download, canvasBlob, zipDownload } from './tool-utils.js'
import { packRectangles, alphaBounds, atlasManifest } from './texture-packer-core.js'

const supported = /\.(png|jpe?g|webp)$/i
function texturePacker() {
  const page = document.createElement('div')
  page.className = 'devTool texturePacker'
  page.innerHTML = `
    <div class="devHeading"><div><h1>TexturePacker 图集打包</h1><p>合并精灵图片，导出 TexturePacker JSON 或 Cocos plist 与 PNG 贴图。</p></div>
      <div class="devActions"><button id="packDemo">${icon('layers')}加载示例</button><button id="packAdd" class="primary">${icon('plus')}添加图片</button><button id="packFolder">${icon('folder')}选择文件夹</button></div></div>
    <input id="packFiles" type="file" accept=".png,.jpg,.jpeg,.webp" multiple hidden><input id="packDir" type="file" webkitdirectory multiple hidden>
    <div class="devColumns"><section class="devPanel">
      <h2>${icon('sliders')}打包设置</h2>
      <label class="devField">文件名<input id="packName" value="sprites" maxlength="100"></label>
      <label class="devField">数据格式<select id="packFormat"><option value="json">TexturePacker JSON Hash</option><option value="json-array">TexturePacker JSON Array</option><option value="plist">Cocos plist（格式 3）</option></select></label>
      <label class="devField">单页最大尺寸<select id="packMax"><option>512</option><option>1024</option><option selected>2048</option><option>4096</option></select></label>
      <label class="devField">每侧留白（px）<input id="packPadding" type="number" min="0" max="32" value="2" step="1"></label>
      <label class="devCheck"><input id="packTrim" type="checkbox" checked>裁剪透明边缘，保留原始尺寸与偏移</label>
      <label class="devCheck"><input id="packPOT" type="checkbox" checked>输出尺寸为 2 的幂</label>
      <div class="devActions"><button id="packBuild" class="primary">${icon('layers')}生成图集</button><button id="packClear">${icon('trash')}清空</button></div>
      <p class="devMeta packHint">拖入静态 PNG、JPG、WebP 或文件夹。内置单页矩形打包，不旋转精灵，留白区域保持透明。</p>
      <div id="packNotice" class="devNotice" role="status" hidden></div>
    </section><section class="devPanel">
      <div class="packBar"><h2>${icon('image')}图集预览</h2><span id="packStats" class="devMeta">尚未生成</span></div>
      <div id="packPreview" class="devPreview"><div class="devEmpty">添加图片后生成图集<br><small>所有处理均在当前浏览器完成</small></div></div>
      <div class="devActions"><button id="packZip" disabled>${icon('download')}下载 PNG + 数据 ZIP</button><button id="packPNG" disabled>下载 PNG</button><button id="packData" disabled>下载数据文件</button></div>
      <div class="packBar packQueueHeading"><h3>图片队列 <span id="packCount">0</span></h3><small>同名文件自动编号</small></div><div id="packList" class="devList"></div>
    </section></div>`
  const $ = id => page.querySelector('#'+id)
  let items = [], result, busy = false
  function notice(message='',error=false) { $('packNotice').hidden=!message; $('packNotice').textContent=message; $('packNotice').dataset.error=error }
  function state() {
    for (const id of ['packZip','packPNG','packData']) $(id).disabled=!result || busy
    for (const id of ['packAdd','packFolder','packDemo','packClear','packBuild','packTrim','packPOT','packMax','packPadding']) $(id).disabled=busy || id==='packBuild' && !items.length
    for (const input of page.querySelectorAll('#packList button')) input.disabled=busy
    $('packCount').textContent=items.length
  }
  function invalidate() {
    result=null
    $('packPreview').innerHTML='<div class="devEmpty">'+(items.length ? '图片或设置已更新，请点击生成图集' : '添加图片后生成图集')+'</div>'
    $('packStats').textContent='尚未生成'
    state()
  }
  function render() {
    $('packList').replaceChildren()
    for (const item of items) {
      const row=document.createElement('div')
      row.className='packRow'
      // loadImage revokes its object URL after decoding. Canvas thumbnails remain valid.
      const thumb=document.createElement('canvas');thumb.width=44;thumb.height=44
      const scale=Math.min(40/item.image.naturalWidth,40/item.image.naturalHeight)
      thumb.getContext('2d').drawImage(item.image,(44-item.image.naturalWidth*scale)/2,(44-item.image.naturalHeight*scale)/2,item.image.naturalWidth*scale,item.image.naturalHeight*scale)
      const text=document.createElement('span');text.textContent=item.name
      const size=document.createElement('small');size.textContent=`${item.image.naturalWidth} × ${item.image.naturalHeight}`;text.append(size)
      const remove=document.createElement('button');remove.innerHTML=icon('x');remove.setAttribute('aria-label','移除 '+item.name)
      remove.onclick=()=>{items=items.filter(i=>i!==item);invalidate();render()}
      row.append(thumb,text,remove);$('packList').append(row)
    }
    state()
  }
  async function perform(action) {
    if (busy) return
    busy=true;state();notice()
    try {await action()} catch(error) {notice(error.message,true)} finally {busy=false;state()}
  }
  async function addFiles(input) {
    const files=[...await input].filter(file=>supported.test(file.name))
    if (!files.length) throw new Error('请选择 PNG、JPG 或 WebP 图片。')
    const errors=[]
    for (const file of files) {
      try {
        const image=await loadImage(file)
        const original=pathOf(file).replaceAll('\\','/').split('/').filter(p=>p && p!=='.' && p!=='..').join('/')
        let name=original,index=2
        while (items.some(item=>item.name===name)) name=original.replace(/(\.[^.]*)?$/,`_${index++}$1`)
        items.push({name,image})
      } catch(error) {errors.push(error.message)}
    }
    invalidate();render()
    if (errors.length) notice(errors.join('；'),true)
  }
  async function build() {
    const padding=Number($('packPadding').value)
    if ($('packPadding').value==='') throw new Error('请输入每侧留白。')
    const frames=[]
    for (const item of items) {
      const sourceWidth=item.image.naturalWidth,sourceHeight=item.image.naturalHeight
      const canvas=document.createElement('canvas');canvas.width=sourceWidth;canvas.height=sourceHeight
      const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(item.image,0,0)
      const bounds=$('packTrim').checked ? alphaBounds(ctx.getImageData(0,0,sourceWidth,sourceHeight).data,sourceWidth,sourceHeight) : {x:0,y:0,width:sourceWidth,height:sourceHeight}
      frames.push({...item,width:bounds.width,height:bounds.height,trimX:bounds.x,trimY:bounds.y,sourceWidth,sourceHeight})
    }
    const atlas=packRectangles(frames,{maxSize:Number($('packMax').value),padding,powerOfTwo:$('packPOT').checked})
    const canvas=document.createElement('canvas');canvas.width=atlas.width;canvas.height=atlas.height
    const ctx=canvas.getContext('2d')
    for (const r of atlas.frames) ctx.drawImage(r.image,r.trimX,r.trimY,r.width,r.height,r.x,r.y,r.width,r.height)
    const png=await canvasBlob(canvas)
    result={atlas,png};$('packPreview').replaceChildren(canvas)
    const usage=atlas.frames.reduce((n,r)=>n+r.width*r.height,0)/(atlas.width*atlas.height)*100
    $('packStats').textContent=`${atlas.width} × ${atlas.height} · ${atlas.frames.length} 张 · 像素占用 ${usage.toFixed(1)}%`
    notice('图集已生成，可下载 PNG 与数据文件。')
  }
  function output() {
    const name=$('packName').value.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/,'') || 'sprites'
    const format=$('packFormat').value
    return {name,ext:format==='plist'?'plist':'json',data:atlasManifest(result.atlas,name+'.png',format)}
  }
  $('packBuild').onclick=()=>perform(build)
  $('packAdd').onclick=()=>$('packFiles').click()
  $('packFolder').onclick=()=>$('packDir').click()
  for (const id of ['packFiles','packDir']) $(id).onchange=e=>{const files=[...e.target.files];e.target.value='';if(files.length)perform(()=>addFiles(files))}
  for (const id of ['packTrim','packPadding','packMax','packPOT']) $(id).onchange=invalidate
  $('packClear').onclick=()=>{items=[];invalidate();render();notice()}
  $('packPNG').onclick=()=>{if(result)download(result.png,output().name+'.png')}
  $('packData').onclick=()=>{if(result){const out=output();download(out.data,out.name+'.'+out.ext)}}
  $('packZip').onclick=()=>perform(async()=>{if(!result)return;const out=output();await zipDownload([{name:out.name+'.png',data:result.png},{name:out.name+'.'+out.ext,data:out.data}],out.name+'.zip')})
  $('packDemo').onclick=()=>perform(async()=>{
    const files=[]
    for (const [index,color] of ['#66e0bf','#c199ff','#ffb177'].entries()) {
      const c=document.createElement('canvas');c.width=80+index*20;c.height=80
      const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(10,10,c.width-20,60,12);ctx.fill()
      files.push(new File([await canvasBlob(c)],`sprite_${index+1}.png`,{type:'image/png'}))
    }
    await addFiles(files);await build()
  })
  render()
  return root=>{
    root.append(page)
    const controller=new AbortController(),{signal}=controller
    document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'&&!document.querySelector('dialog[open]')){e.preventDefault();if(!busy)$('packAdd').click()}},{signal})
    document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();page.classList.toggle('dragging',!busy);e.dataTransfer.dropEffect=busy?'none':'copy'}},{signal})
    document.addEventListener('dragleave',e=>{if(!e.relatedTarget)page.classList.remove('dragging')},{signal})
    document.addEventListener('drop',e=>{e.preventDefault();page.classList.remove('dragging');if(!busy&&!document.querySelector('dialog[open]'))perform(()=>addFiles(droppedFiles(e.dataTransfer,supported)))},{signal})
    return ()=>{controller.abort();page.classList.remove('dragging')}
  }
}
let mount
export function mountTexturePacker(root) {mount??=texturePacker();return mount(root)}
