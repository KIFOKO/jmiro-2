package io.github.kifoko.jmiro2;

import android.app.Activity;
import android.content.*;
import android.net.Uri;
import android.os.Bundle;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.concurrent.*;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String APP = "https://app.jmiro.invalid/";
    private WebView web;
    private View video;
    private ValueCallback<Uri[]> picker;
    private final ExecutorService pool = Executors.newFixedThreadPool(5);

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff191a1e);
        android.widget.FrameLayout frame=new android.widget.FrameLayout(this);
        frame.addView(web);
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            android.graphics.Insets edges = insets.getInsets(WindowInsets.Type.systemBars()
                | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(edges.left,edges.top,edges.right,edges.bottom);
            return WindowInsets.CONSUMED;
        });
        setContentView(frame);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "JmiroAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest request) {
                String url=request.getUrl().toString();
                if (url.startsWith(APP)) {
                    String path = request.getUrl().getPath().substring(1);
                    if (path.isEmpty()) path="index.html";
                    if (!path.contains("..")) try {
                        String ext=path.substring(path.lastIndexOf('.')+1);
                        String mime=MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                        if (ext.equals("js")||ext.equals("mjs")) mime="text/javascript";
                        if (ext.equals("woff2")) mime="font/woff2";
                        return new WebResourceResponse(mime,"UTF-8",getAssets().open(path));
                    } catch (IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",null);
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView w, ValueCallback<Uri[]> callback,FileChooserParams params) {
                if(picker!=null) picker.onReceiveValue(null);
                picker=callback;
                Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE,true);
                try {startActivityForResult(i,1);}
                catch(ActivityNotFoundException e){picker=null;callback.onReceiveValue(null);}
                return true;
            }
            @Override public void onShowCustomView(View view,CustomViewCallback cb){
                video=view;
                addContentView(video,new ViewGroup.LayoutParams(-1,-1));
            }
            @Override public void onHideCustomView(){
                if(video!=null)((ViewGroup)video.getParent()).removeView(video);
                video=null;
            }
        });
        web.loadUrl(APP);
    }
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){
        super.onActivityResult(requestCode,resultCode,data);
        if(requestCode!=1||picker==null)return;
        ArrayList<Uri> uris=new ArrayList<>();
        if(resultCode==RESULT_OK&&data!=null){
            ClipData clip=data.getClipData();
            if(clip!=null)for(int i=0;i<clip.getItemCount();i++)uris.add(clip.getItemAt(i).getUri());
            else if(data.getData()!=null)uris.add(data.getData());
        }
        uris.removeIf(uri->uri==null||!"content".equals(uri.getScheme()));
        picker.onReceiveValue(uris.isEmpty()?null:uris.toArray(new Uri[0]));
        picker=null;
    }
    @Override protected void onPause(){
        web.evaluateJavascript("document.activeElement?.blur()",null);
        super.onPause();
    }
    @Override protected void onDestroy(){
        pool.shutdownNow();
        web.destroy();
        super.onDestroy();
    }
    public final class Bridge {
        @JavascriptInterface public void copy(String text){
            runOnUiThread(()->getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("Jmiro",text)));
        }
        @JavascriptInterface public void open(String address){
            Uri uri=Uri.parse(address);
            if("https".equals(uri.getScheme())||"http".equals(uri.getScheme()))
                try {startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(ActivityNotFoundException ignored){}
        }
        @JavascriptInterface public void latestRelease(){
            pool.execute(()->{
                HttpURLConnection c=null;
                try {
                    c=(HttpURLConnection)new URL("https://github.com/KIFOKO/jmiro-2/releases/latest").openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(4000);
                    c.setReadTimeout(5000);
                    c.setRequestMethod("HEAD");
                    String location=c.getHeaderField("Location");
                    if(location!=null){
                        String script="window.jmiroRelease?.("+JSONObject.quote(location)+")";
                        runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript(script,null);});
                    }
                } catch(IOException ignored){} finally {if(c!=null)c.disconnect();}
            });
        }
        @JavascriptInterface public void request(int id,String origin,String body,String token){
            pool.execute(()->{
                String response="";
                HttpURLConnection c=null;
                try{
                    URL u=new URL(origin+"/jmiro");
                    if(!("https".equals(u.getProtocol())||"http".equals(u.getProtocol()))||u.getUserInfo()!=null)return;
                    c=(HttpURLConnection)u.openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setRequestMethod("POST");
                    c.setRequestProperty("Content-Type","application/json");
                    c.setRequestProperty("X-Jmiro","1");
                    c.setRequestProperty("Authorization","Bearer "+token);
                    c.setConnectTimeout(4000);
                    c.setReadTimeout(5000);
                    c.setDoOutput(true);
                    byte[] data=body.getBytes(StandardCharsets.UTF_8);
                    c.setFixedLengthStreamingMode(data.length);
                    try(OutputStream out=c.getOutputStream()){out.write(data);}
                    try(InputStream in=c.getResponseCode()<400?c.getInputStream():c.getErrorStream()){
                        ByteArrayOutputStream buf=new ByteArrayOutputStream();
                        byte[] bytes=new byte[16384];
                        int n;
                        while((n=in.read(bytes))!=-1){
                            if(buf.size()+n>10*1024*1024)throw new IOException();
                            buf.write(bytes,0,n);
                        }
                        response=buf.toString("UTF-8");
                    }
                }catch(Exception ignored){}finally{
                    if(c!=null)c.disconnect();
                    String script="window.jmiroResponse?.("+id+","+JSONObject.quote(response)+")";
                    runOnUiThread(()->{if(!isDestroyed())web.evaluateJavascript(script,null);});
                }
            });
        }
    }
}
