import { mountCompressor } from './compress.js'
import { mountAtlas } from './atlas.js'
import { mountTween } from './tween.js'
import { mountTexturePacker } from './texture-packer.js'
import { mountBMFont } from './bmfont.js'

// The home cards, navigation and keyboard shortcuts share this list.
// New standalone tools can supply mount(element) instead of viewer formats.
export const tools = [
  {
    id:'animation', name:'动画查看器', icon:'layers', color:'#62efd3', tint:'#101c27',
    art:'art-animation.svg', description:'预览 WebP 动画，切换 Spine 动作与皮肤',
    types:['WebP', 'Spine', 'PNG', 'JPG'], accept:'.webp,.png,.jpg,.jpeg,.json,.skel,.atlas,.txt',
    empty:'拖入动画或图片', tip:'支持动态 WebP、Spine 骨骼动画、PNG 和 JPG'
  },
  {
    id:'video', name:'视频查看器', icon:'frames', color:'#c199ff', tint:'#19162c',
    art:'art-video.svg', description:'逐帧查看 MP4，最多同步对照 4 路视频',
    types:['MP4'], accept:'.mp4', empty:'拖入 MP4 视频',
    tip:'一次选择多段视频，最多 4 路同步播放与逐帧对照'
  },
  {
    id:'compress', name:'图片压缩', icon:'compress', color:'#ffb177', tint:'#251922',
    art:'art-compress.svg', description:'批量压缩、转换格式，对比画质与体积',
    mount:mountCompressor
  },
  {
    id:'atlas', name:'图集查看与拆分', icon:'atlas', color:'#7ecbff', tint:'#102336',
    description:'查看精灵区域，恢复裁剪尺寸并批量拆分 PNG', mount:mountAtlas
  },
  {
    id:'tween', name:'Tween 曲线编辑器', icon:'curve', color:'#f2a6dc', tint:'#2b1930',
    description:'拖动缓动曲线，预览动画并复制 Cocos Tween 代码', mount:mountTween
  },
  {
    id:'texturepacker', name:'TexturePacker', icon:'pack', color:'#ffcb80', tint:'#2c2119',
    description:'合并精灵贴图，导出 JSON 或 Cocos plist 图集', mount:mountTexturePacker
  },
  {
    id:'bmfont', name:'BMFont', icon:'font', color:'#a9c4ff', tint:'#1c223a',
    description:'字体或散图生成位图字体，自定义画布并导出', mount:mountBMFont
  }
]
const home = {id:'home', name:'首页', icon:'home', color:'#a3beff'}
const pages = [home, ...tools]
const $ = id => document.getElementById(id)
const icon = name => '<svg class="icon" aria-hidden="true"><use href="icons.svg#' + name + '"/></svg>'

function entry(tool, card) {
  const link = document.createElement('a')
  link.href = '#' + tool.id
  link.id = (card ? 'launch-' : 'tab-') + tool.id
  link.style.setProperty('--accent', tool.color || home.color)
  if (card) {
    link.style.setProperty('--tint', tool.tint || '#191e30')
    link.className = 'toolCard'
    link.innerHTML = '<div class="art"></div><div class="cardBody"><div><h2>' + icon(tool.icon) +
      '<span></span></h2><p></p></div><div class="launchArrow">' + icon('arrow') + '</div></div>'
    link.querySelector('p').textContent = tool.description
    const art = link.querySelector('.art')
    if (tool.art) {
      const img = new Image()
      img.alt = ''
      img.src = tool.art
      art.append(img)
    } else art.innerHTML = icon(tool.icon)
  } else {
    link.innerHTML = icon(tool.icon) + '<span></span>'
    link.setAttribute('aria-keyshortcuts', 'Alt+' + pages.indexOf(tool))
  }
  link.querySelector('span').textContent = tool.name
  return link
}

export function navigation(onChange) {
  let selected, unmount
  for (const page of pages) {
    $('tabs').append(entry(page, false))
    if (page !== home) $('toolGrid').append(entry(page, true))
  }
  function route() {
    const next = pages.find(p => p.id === location.hash.slice(1)) || home
    if (next === selected) return
    if (typeof unmount === 'function') unmount()
    $('toolPage').replaceChildren()
    selected = next
    for (const link of $('tabs').children) {
      if (link.hash === '#' + next.id) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    document.title = '星匣 StarKit · ' + (next === home ? '创作百宝箱' : next.name)
    document.body.dataset.tool = next.id
    $('home').hidden = next !== home
    $('workspace').hidden = !next.types
    $('toolPage').hidden = !next.mount
    $('local').hidden = !!next.types
    $('overlay').hidden = true
    $('menu').hidden = !next.types
    $('openers').hidden = !!next.mount
    $(next === home ? 'quickActions' : 'headerActions').append($('openers'))
    $(next.types ? 'stage' : 'home').append($('error'))
    $('files').accept = next.accept || tools.filter(t => t.accept).map(t => t.accept).join(',')
    if (next.types) {
      $('formats').textContent = next.types.join(' · ')
      $('emptyTitle').textContent = next.empty
      $('emptyTip').textContent = next.tip
      $('emptyArt').src = next.art
      $('canvas').setAttribute('aria-label', next.name + '预览')
    }
    onChange(next)
    unmount = next.mount?.($('toolPage'))
    $('tab-' + next.id).scrollIntoView({block:'nearest', inline:'nearest'})
  }
  function open(tool) {
    if (selected !== tool) history.pushState(null, '', '#' + tool.id)
    route()
  }
  window.addEventListener('hashchange', route)
  document.addEventListener('keydown', e => {
    if (document.querySelector('dialog[open]') || !e.altKey || e.ctrlKey || e.metaKey || !/^\d$/.test(e.key)) return
    const tool = pages[Number(e.key)]
    if (tool) {
      e.preventDefault()
      open(tool)
    }
  })
  return {open, route}
}
