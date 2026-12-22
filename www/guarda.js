/* Movix: barreira contra versões antigas do app (SharedWorker, iniciado pelo registro.js; explicação completa em registro.js, entrar()).
   Vive enquanto existir QUALQUER janela da versão nova: a janela que abriu primeiro pode fechar ou cair sem soltar a trava "movix-dados", que
   é a única coisa que a versão antiga respeita. Não lê nem grava dados do usuário. Os nomes das travas não podem mudar entre versões. */
"use strict";
const paraSempre = () => new Promise(() => {});
function guardar() {
  navigator.locks.request("movix-guarda", async () => {
    const l = (await navigator.locks.query()).held, tomar = l.some((x) => x.name === "movix-presenca");      // janelas novas já abertas (este worker reiniciou)
    if (tomar && l.some((x) => x.name === "movix-dados" && x.mode === "shared") && typeof BroadcastChannel === "function") new BroadcastChannel("movix-registro").postMessage("antiga");
    await navigator.locks.request("movix-dados", tomar ? { steal: true } : { mode: "exclusive" }, paraSempre);
  }).catch(() => setTimeout(guardar, 500));
}
guardar();
