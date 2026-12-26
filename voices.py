# opens the app window and prints how many voices, over time
import sys,os,time,subprocess
sys.argv=['x',sys.argv[1]]
src=open('/w/tools/shared_window.py').read().rsplit('\nmain()',1)[0]
src=src.replace('os.path.abspath(__file__)',"'/w/tools/x'")
sys.path.insert(0,'/w/tools')
exec(src)
with sync_playwright() as pw:
    a=App(server_build.server())
    try:
        until(a.library,40); t=time.time(); S=subprocess.run(['sh','-c','pgrep -af speech-disp'],capture_output=True,text=True).stdout; print('before',S)
        n=js(pw,a,"async()=>{const o=[];for(let i=0;i<30;i++){const n=speechSynthesis.getVoices().length;if(!o.length||o[o.length-1][1]!==n)o.push([i*.5,n]);if(n)break;await new Promise(r=>setTimeout(r,500))}return o}")
        print('voices over time',n)
        print(subprocess.run(['sh','-c','pgrep -af speech-disp; ls -la $XDG_RUNTIME_DIR/speech-dispatcher'],capture_output=True,text=True)); print([l for l in a.output().splitlines() if 'peech' in l or 'tts' in l][:5])
    finally: a.stop()
