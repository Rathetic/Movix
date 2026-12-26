const { criarApp, SEED_BASE } = require("./_app");
(async()=>{const at=(id,x)=>({ id, servicoId: "s1", nome: "Corte", data: "2026-12-10", precoTabela: 50, desconto: 0, valor: 50, ...x });
for(const n of [0,1,2]){const a=await criarApp({seed:{...SEED_BASE(),"motograna:atendimentos":[at("a1",{pagamento:"pix"})]}});
const x=()=>[...a.w.document.getElementById("listaAtendimentos").querySelectorAll("button")].map(b=>b.textContent).join();console.log(n,x(),a.ev("typeof botaoRecibo"),a.ev("(()=>typeof botaoRecibo)()"));a.ev("renderizarServicos()");console.log(" 1x",x());a.ev("renderizarServicos()");console.log(" 2x",x(), a.ev("podeTerRecibo(extras.atendimentos[0])"));a.fechar()}})()
