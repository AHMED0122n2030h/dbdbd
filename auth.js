// auth.js — تسجيل الدخول وإنشاء حساب + Google
(function () {
  "use strict";

  const { supabase } = window.Guigu;

  const tabLogin = document.getElementById("tab-login");
  const tabSignup = document.getElementById("tab-signup");
  const loginForm = document.getElementById("login-form");
  const signupForm = document.getElementById("signup-form");
  const errorBox = document.getElementById("error");
  const googleBtn = document.getElementById("google-btn");

  function showError(message, type = "error") {
    errorBox.innerHTML = "";
    if (typeof message === "string") errorBox.textContent = message;
    else errorBox.appendChild(message);
    errorBox.classList.add("show");
    errorBox.style.color = type === "success" ? "#2ecc71" : "";
  }

  function clearError() {
    errorBox.classList.remove("show");
    errorBox.innerHTML = "";
  }

  function friendlyError(err) {
    const msg = (err && err.message) || String(err || "");
    if (/Email not confirmed/i.test(msg)) return "الحساب يحتاج تفعيل بريد. تم ضبط القاعدة الجديدة لتجاوز هذا في الحسابات الجديدة؛ أنشئ حسابًا جديدًا أو أعد المحاولة.";
    if (/Invalid login credentials/i.test(msg)) return "بيانات الدخول غير صحيحة (البريد أو كلمة المرور).";
    if (/User already registered/i.test(msg)) return "هذا البريد مسجّل مسبقًا. جرّب تسجيل الدخول.";
    if (/Unsupported provider|provider is not enabled/i.test(msg)) return "تسجيل Google غير جاهز حاليًا. استخدم التسجيل بالبريد وكلمة المرور؛ الحسابات الجديدة تعمل مباشرة بدون تأكيد بريد.";
    if (/rate limit/i.test(msg)) return "محاولات كثيرة، انتظر دقيقة ثم أعد المحاولة.";
    return msg;
  }

  function showResend(email) {
    const wrap = document.createElement("div");
    wrap.innerHTML = `
      <div style="margin-bottom:8px">هذا الحساب القديم يحتاج تفعيل بريد.</div>
      <div style="font-size:13px;opacity:.85;margin-bottom:10px">أنشئ حسابًا جديدًا على قاعدة Lovable الجديدة بنفس البريد أو ببريد آخر، وسيعمل مباشرة.</div>
    `;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn primary";
    btn.style.marginTop = "4px";
    btn.textContent = "اذهب للتسجيل";
    btn.onclick = () => {
      tabSignup.click();
      document.getElementById("signup-email").value = email;
    };
    wrap.appendChild(btn);
    showError(wrap);
  }

  tabLogin.onclick = () => {
    tabLogin.classList.add("active");
    tabSignup.classList.remove("active");
    loginForm.style.display = "block";
    signupForm.style.display = "none";
    clearError();
  };

  tabSignup.onclick = () => {
    tabSignup.classList.add("active");
    tabLogin.classList.remove("active");
    signupForm.style.display = "block";
    loginForm.style.display = "none";
    clearError();
  };

  supabase.auth.getSession().then(({ data }) => {
    if (data.session) window.location.href = "index.html";
  });

  loginForm.onsubmit = async (event) => {
    event.preventDefault();
    clearError();
    const email = document.getElementById("login-email").value.trim();
    const password = document.getElementById("login-password").value;
    const submit = loginForm.querySelector("button[type='submit']");
    submit.disabled = true;
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) {
        if (/Email not confirmed/i.test(error.message)) return showResend(email);
        return showError("فشل الدخول: " + friendlyError(error));
      }
      window.location.href = "index.html";
    } finally {
      submit.disabled = false;
    }
  };

  signupForm.onsubmit = async (event) => {
    event.preventDefault();
    clearError();
    const display_name = document.getElementById("signup-name").value.trim();
    const email = document.getElementById("signup-email").value.trim();
    const password = document.getElementById("signup-password").value;
    const submit = signupForm.querySelector("button[type='submit']");
    submit.disabled = true;
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { display_name },
          emailRedirectTo: new URL("login.html", location.href).href,
        },
      });
      if (error) return showError("فشل التسجيل: " + friendlyError(error));

      if (data.session) {
        window.location.href = "index.html";
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
      if (!signInErr) {
        window.location.href = "index.html";
        return;
      }

      tabLogin.click();
      document.getElementById("login-email").value = email;
      document.getElementById("login-password").value = password;
      showError("تم إنشاء الحساب. اضغط دخول الآن بنفس البيانات.", "success");
    } finally {
      submit.disabled = false;
    }
  };

  if (googleBtn) {
    googleBtn.onclick = async () => {
      clearError();
      if (location.protocol === "file:") {
        return showError("Google OAuth لا يعمل عند فتح الملفات من القرص (file://). ارفع الملفات على خادم أو استخدم Live Server.");
      }
      googleBtn.disabled = true;
      try {
        const redirectTo = new URL("index.html", location.href).href;
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo },
        });
        if (error) showError("فشل الدخول بجوجل: " + friendlyError(error));
      } finally {
        googleBtn.disabled = false;
      }
    };
  }
})();
