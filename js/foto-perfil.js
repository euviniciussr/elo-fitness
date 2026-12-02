// Foto de perfil (personal e aluno). Bucket público `fotos-perfil` (0050):
// cada conta só escreve na própria pasta `<auth.uid()>/...`.
//
// Antes de enviar, a foto é reduzida e convertida pra JPEG no próprio
// aparelho: foto de celular vem com 3–12MB e às vezes em HEIC (iPhone), que
// o Chrome/Android não exibem. Se o navegador não conseguir decodificar a
// imagem, envia o arquivo original.
const FotoPerfil = (function () {
  const LADO_MAX = 512;
  const LADO_HD = 1600;

  function carregarImagem(file) {
    return new Promise(function (resolve, reject) {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('imagem inválida')); };
      img.src = url;
    });
  }

  // Duas versões: a normal (512px, leve, pros avatares das listas) e uma em
  // alta (<arquivo>-hd.jpg, até 1600px) que abre quando alguém clica na foto.
  async function comprimir(file) {
    try {
      const img = await carregarImagem(file);
      const gerar = async function (ladoMax, qualidade) {
        const escala = Math.min(1, ladoMax / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * escala));
        const h = Math.max(1, Math.round(img.naturalHeight * escala));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);
        return new Promise(function (r) { canvas.toBlob(r, 'image/jpeg', qualidade); });
      };
      const blob = await gerar(LADO_MAX, 0.88);
      const hd = await gerar(LADO_HD, 0.92);
      if (blob) return { blob: blob, hd: hd, ext: 'jpg', tipo: 'image/jpeg' };
    } catch (e) {}
    const ext = ((file.name || '').split('.').pop() || 'jpg').toLowerCase();
    return { blob: file, ext: ext, tipo: file.type || 'image/jpeg' };
  }

  function pathHd(path) { return path.replace(/\.jpg$/, '-hd.jpg'); }

  // Envia e devolve { path, url } ou lança erro com mensagem legível.
  async function enviar(file, prefixo) {
    const { data: { user } } = await supabaseClient.auth.getUser();
    if (!user) throw new Error('Sessão expirada. Entre de novo.');
    const f = await comprimir(file);
    const path = user.id + '/' + prefixo + '-' + Date.now() + '.' + f.ext;
    const { error } = await supabaseClient.storage.from('fotos-perfil').upload(path, f.blob, { upsert: true, contentType: f.tipo });
    if (error) throw new Error(error.message);
    if (f.hd) await supabaseClient.storage.from('fotos-perfil').upload(pathHd(path), f.hd, { upsert: true, contentType: 'image/jpeg' });
    return { path: path, url: urlPublica(path) };
  }

  function urlPublica(path) {
    return path ? supabaseClient.storage.from('fotos-perfil').getPublicUrl(path).data.publicUrl : '';
  }

  // Remove fotos antigas da própria pasta (mantém a atual). Falha é ignorada.
  async function limparAntigas(prefixo, pathAtual) {
    try {
      const { data: { user } } = await supabaseClient.auth.getUser();
      const { data } = await supabaseClient.storage.from('fotos-perfil').list(user.id, { limit: 100 });
      const velhas = (data || []).map(function (o) { return user.id + '/' + o.name; })
        .filter(function (p) { return p !== pathAtual && p !== pathHd(pathAtual || '') && p.indexOf(user.id + '/' + prefixo + '-') === 0; });
      if (velhas.length) await supabaseClient.storage.from('fotos-perfil').remove(velhas);
    } catch (e) {}
  }

  return { enviar: enviar, urlPublica: urlPublica, limparAntigas: limparAntigas };
})();
