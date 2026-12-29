import { useCallback, useEffect, useRef, useState } from 'react';
import { Monitor, Library, User, Download, X, Box } from 'lucide-react';
import { usePortalStore } from '@/stores/usePortalStore';
import { mountRoom } from './room';

const labels=['我的作品','资源导航','关于我','软件下载'];
export default function Studio(){
  const canvas=useRef<HTMLCanvasElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const [panel,setPanel]=useState(0);
  const [failed,setFailed]=useState(false);
  const {sites,settings,loading,error,load}=usePortalStore();
  const profile=settings.site_profile;
  const open=useCallback((id:number)=>{
    if(id===3){ location.assign('/software');return; }
    setPanel(id);dialog.current?.showModal();
  },[]);
  useEffect(()=>{
    void load();
    try{return mountRoom(canvas.current!,open)}
    catch {setFailed(true)}
  },[load,open]);
  const featured=sites.filter(s=>s.isFeatured);
  const list=panel===0 && featured.length?featured:sites;
  return <main className="fixed inset-0 text-[#583c2f]" style={{background:'radial-gradient(ellipse at 48% 38%, #fff9e8, #f1d8bb)'}}>
    <div className="absolute left-1/2 top-[55%] h-[10%] sm:top-[65%] sm:h-[15%] w-[min(66vw,70vh)] -translate-x-1/2 rounded-[100%] bg-[#915c38]/30 blur-2xl" />
    <canvas ref={canvas} className="absolute inset-0 h-full w-full touch-none" aria-label="拖动旋转工作室，点击电脑、书架、画框和笔记本探索" />
    <header className="absolute inset-x-0 top-0 flex items-center justify-between gap-4 p-5 md:p-9">
      <div className="flex min-w-0 items-center gap-3"><Box size={31} className="shrink-0"/>
        <div className="min-w-0"><h1 className="truncate text-lg font-bold">{profile?.title || '我的工作室'}</h1>
        <p className="text-[10px] tracking-[.3em]">PERSONAL STUDIO</p></div>
      </div>
      <a href="/" className="flex rounded-full bg-white/70 p-1 text-sm font-semibold shadow-sm" aria-label="返回 2D 首页"><span className="px-4 py-2">2D</span><span className="rounded-full bg-[#5a7056] px-4 py-2 text-white">3D</span></a>
    </header>
    {failed && <div className="absolute inset-x-0 top-1/2 text-center">设备无法显示 3D 场景，<a className="underline" href="/">返回 2D 版</a></div>}
    <footer className="absolute inset-x-0 bottom-5 flex flex-col items-center gap-3">
      {!failed && <p className="rounded-full bg-[#fff7e9]/85 px-4 py-1 text-xs">左右拖动旋转 · 点击房间里的物品探索</p>}
      <nav className="flex rounded-3xl border border-white/60 bg-[#fffaf0]/95 p-1.5 shadow-xl shadow-amber-950/10">
        {[Monitor,Library,User,Download].map((Icon,i)=><button key={i} onClick={()=>open(i)} className="flex w-[22vw] max-w-28 cursor-pointer flex-col items-center gap-1 rounded-2xl py-2 text-xs font-medium transition hover:bg-[#e7e9d7]"><Icon size={21}/>{labels[i]}</button>)}
      </nav>
    </footer>
    <dialog ref={dialog} className="m-auto max-h-[76vh] w-[min(90vw,460px)] rounded-3xl bg-[#fff9ee] p-6 text-[#583c2f] shadow-xl backdrop:bg-[#392719]/35">
      <div className="mb-5 flex items-center justify-between"><h2 className="text-xl font-bold">{labels[panel]}</h2><button aria-label="关闭" onClick={()=>dialog.current?.close()}><X/></button></div>
      {loading?'正在加载…':error?<button onClick={()=>void load()}>加载失败，重新加载</button>:panel===2?
        <div className="space-y-3"><strong>{profile?.title}</strong><p>{profile?.intro || profile?.subtitle || '欢迎来到我的工作室'}</p>
        {profile?.email && <a className="block underline" href={'mailto:'+profile.email}>{profile.email}</a>}
        {profile?.github && <a className="underline" href={profile.github}>GitHub</a>}</div>:
        list.length?list.map(s=><a key={s.id} className="block border-t border-black/10 py-3 hover:text-green-800" href={s.url} target="_blank" rel="noreferrer"><strong>{s.title} ↗</strong><p className="text-sm opacity-75">{s.description}</p></a>):'暂无内容'}
    </dialog>
  </main>
}
