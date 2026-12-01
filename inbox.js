(() => {
  const db = window.supabase.createClient(HADER_SUPABASE_CONFIG.url, HADER_SUPABASE_CONFIG.publishableKey);
  const el = id => document.getElementById(id);
  const phone = el("phone");
  let uid, registration, subscription, enabled=false, limit=25, version=0;
  const marker = "balsam-push-owner-v1";
  async function inbox() {
    const token=++version;
    const {data:{session}}=await db.auth.getSession();
    if (token!==version) return;
    if (uid!==session?.user.id) {renderNotificationList([], async () => {});el("more").hidden=true;limit=25;}
    uid=session?.user.id;
    el("account").hidden=!uid;
    if (!uid) {el("status").textContent="سجّل الدخول من بوابتك لعرض تنبيهاتك.";el("more").hidden=true;return;}
    const {data,error}=await db.from("notifications").select("id,title,message,is_read,created_at")
      .eq("user_id",uid).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(limit+1);
    if (token!==version) return;
    if (error) {el("status").textContent="تعذر تحميل التنبيهات. حاول تحديث الصفحة.";return;}
    el("status").textContent=data.length?"":"ليس لديك تنبيهات حتى الآن.";
    el("more").hidden=data.length<=limit;
    const owner = uid;
    renderNotificationList(data.slice(0, limit), async id => {
      if (owner !== uid) return;
      try {
        const {error} = await db.rpc("balsam_notice_read", {notice: id});
        if (error) throw error;
        if (owner === uid) await inbox();
      } catch {
        if (owner === uid) el("status").textContent = "تعذر تحديث التنبيه.";
      }
    });
  }
  function phoneLabel() {
    enabled=Boolean(subscription && localStorage.getItem(marker)===uid);
    phone.textContent=enabled?"إيقاف إشعارات هذا الهاتف":"تفعيل إشعارات الهاتف";
  }
  async function setup() {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      el("device").textContent="على الآيفون، أضف حاضر إلى الشاشة الرئيسية وافتحه من أيقونته لتفعيل الإشعارات.";
      return;
    }
    await navigator.serviceWorker.register("./push-worker.js");
    registration=await navigator.serviceWorker.ready;
    subscription=await registration.pushManager.getSubscription();
    phoneLabel();
    phone.disabled=false;
  }
  phone.onclick=async()=>{
    phone.disabled=true;
    try {
      if (enabled && subscription) {
        const {error}=await db.rpc("balsam_push_device",{p_subscription:subscription.toJSON(),p_enable:false});
        if(error)throw error;
        await subscription.unsubscribe();subscription=null;localStorage.removeItem(marker);
        el("device").textContent="توقفت إشعارات هذا الهاتف.";
      } else {
        if(await Notification.requestPermission()!=="granted"){el("device").textContent="اسمح بإشعارات حاضر من إعدادات الجهاز لتفعيلها.";return;}
        const {data,error}=await db.functions.invoke("balsam-push",{body:{action:"key"}});
        if(error || !data?.publicKey)throw new Error();
        const key=Uint8Array.from(atob(data.publicKey.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
        // An account change must not claim a previous account's endpoint.
        const owner=uid;
        const {data:{session:before}}=await db.auth.getSession();
        if (!owner || before?.user.id!==owner) throw new Error("Session changed");
        subscription=await registration.pushManager.getSubscription();
        if (subscription && localStorage.getItem(marker)!==owner) {
          if (!await subscription.unsubscribe()) throw new Error("Unable to reset previous device subscription");
          subscription=null;
        }
        subscription=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
        const {data:{session:after}}=await db.auth.getSession();
        if (after?.user.id!==owner || uid!==owner) throw new Error("Session changed");
        const saved=await db.rpc("balsam_push_device",{p_subscription:subscription.toJSON(),p_enable:true});
        if(saved.error)throw saved.error;
        localStorage.setItem(marker,owner);el("device").textContent="تم تفعيل إشعارات حاضر على هذا الهاتف.";
      }
    } catch {el("device").textContent="تعذر تغيير إعداد الإشعارات. حاول مجدداً.";}
    finally {phoneLabel();phone.disabled=false;}
  };
  el("more").onclick=()=>{limit+=25;inbox();};
  db.auth.onAuthStateChange((event)=>{if(event==="SIGNED_OUT")localStorage.removeItem(marker);setTimeout(()=>{inbox().then(phoneLabel);},0);});
  inbox().then(setup).catch(()=>{el("device").textContent="تعذر تهيئة إشعارات الهاتف.";});
  setInterval(()=>{if(!document.hidden)inbox();},30000);
})();

