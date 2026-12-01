// Contador de mensagens não lidas no item "Mensagens" do menu do personal
// (menu lateral e folha "Mais" do celular). Atualiza em tempo real.
// O x-dc re-renderiza o menu e apaga o que foi escrito nele, por isso o
// número é reaplicado sempre que o DOM muda.
(function () {
  let total = 0;

  function pintar() {
    document.querySelectorAll('.chat-badge-menu').forEach(function (s) {
      const txt = total > 0 ? (total > 99 ? '99+' : String(total)) : '';
      if (s.textContent === txt) return;
      s.textContent = txt;
      s.style.cssText = total > 0
        ? 'margin-left:auto;min-width:20px;height:20px;border-radius:10px;background:#f97316;color:#fff;font-size:11px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;padding:0 6px;'
        : 'margin-left:auto;';
    });
    document.querySelectorAll('.pf-more-sheet a[href="mensagens.html"] span').forEach(function (s) {
      const txt = total > 0 ? 'Mensagens (' + total + ')' : 'Mensagens';
      if (s.textContent !== txt) s.textContent = txt;
    });
  }

  async function contar(uid) {
    const { count, error } = await supabaseClient.from('mensagens')
      .select('id', { count: 'exact', head: true })
      .eq('trainer_id', uid).eq('remetente', 'aluno').eq('lida', false);
    if (error) return;
    total = count || 0;
    pintar();
  }

  async function iniciar() {
    if (typeof supabaseClient === 'undefined') return;
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (!session) return;
    const uid = session.user.id;
    await contar(uid);
    window.addEventListener('pageshow', function (e) { if (e.persisted) contar(uid); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') contar(uid); });
    let t = null;
    supabaseClient.channel('chat-badge-' + uid)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'mensagens', filter: 'trainer_id=eq.' + uid }, function () {
        clearTimeout(t); t = setTimeout(function () { contar(uid); }, 400);
      })
      .subscribe();
    new MutationObserver(pintar).observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
