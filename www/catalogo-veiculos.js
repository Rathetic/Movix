/* Movix – lista de marcas e modelos para o cadastro de veículo (Garagem → "Cadastrar novo veículo").
   Carregada só quando o formulário é aberto. Serve apenas para SUGERIR nomes padronizados: o veículo continua sendo salvo
   com marca e modelo em texto, e quem não encontrar o seu escolhe "Outra marca" / "Outro modelo" e digita.
   Os anos NÃO dependem do modelo (lista única do próximo ano até 1980, mais "Mais antigo"), para não barrar ninguém.
   Para editar: tipos iguais aos do cadastro (Motocicleta, Carro, Caminhão; "Outro" fica sem lista), marca → modelos na ordem
   em que devem aparecer, nomes com até 30 caracteres, sem repetir. Copie o arquivo também para www/. */
(function () {
  "use strict";
  var lista = {
    Motocicleta: {
      Honda: ["CG 125 Fan", "CG 125 Titan", "CG 150 Fan", "CG 150 Titan", "CG 150 Start", "CG 160 Fan", "CG 160 Start", "CG 160 Titan",
        "CG 160 Cargo", "Biz 100", "Biz 110i", "Biz 125", "Pop 100", "Pop 110i", "NXR 125 Bros", "NXR 150 Bros", "NXR 160 Bros",
        "XRE 190", "XRE 300", "XRE 300 Sahara", "XR 300L Tornado", "CB 250F Twister", "CB 300F Twister", "CB 300R", "CB 500F",
        "CB 500X", "NX 500", "CB 650R", "NC 750X", "PCX 150", "PCX 160", "Elite 125", "Lead 110", "ADV 150", "ADV 160"],
      Yamaha: ["YBR 125 Factor", "Factor 125i", "Factor 150", "Fazer 150", "Fazer 250", "Fazer FZ15", "Fazer FZ25", "XTZ 125",
        "Crosser 150", "Lander 250", "Ténéré 250", "Neo 125", "Fluo 125", "NMax 160", "XMax 250", "MT-03", "MT-07", "MT-09", "R3"],
      Suzuki: ["Yes 125", "Intruder 125", "GSR 150i", "Burgman 125i", "V-Strom 650"],
      Haojue: ["DK 150", "DK 160", "DR 160", "NK 150", "Master Ride 150", "Chopper Road 150", "Lindy 125", "VR 150"],
      Shineray: ["Jet 50", "Phoenix 50", "Worker 125", "Worker 150", "SHI 175"],
      Dafra: ["Apache RTR 160", "Apache RTR 200", "Riva 150", "Speed 150", "Super 100", "Zig 50", "NH 190", "Next 250",
        "Citycom 300i", "Cruisym 150", "Maxsym 400i"],
      Mottu: ["Sport 110i"],
      "Royal Enfield": ["Hunter 350", "Meteor 350", "Classic 350", "Himalayan", "Interceptor 650", "Continental GT 650"],
      Kawasaki: ["Ninja 300", "Ninja 400", "Z400", "Z650", "Z900", "Versys 650"],
      BMW: ["G 310 R", "G 310 GS", "F 750 GS", "F 850 GS", "R 1250 GS"],
      Triumph: ["Speed 400", "Trident 660", "Street Triple", "Tiger 900"]
    },
    Carro: {
      Fiat: ["Uno", "Mobi", "Argo", "Cronos", "Palio", "Siena", "Grand Siena", "Punto", "Idea", "Strada", "Toro", "Fiorino", "Doblò",
        "Pulse", "Fastback"],
      Volkswagen: ["Gol", "Voyage", "Fox", "SpaceFox", "Up!", "Polo", "Virtus", "Golf", "Jetta", "Saveiro", "Nivus", "T-Cross"],
      Chevrolet: ["Celta", "Classic", "Corsa", "Agile", "Prisma", "Onix", "Onix Plus", "Cobalt", "Spin", "Cruze", "Tracker",
        "Montana", "S10"],
      Renault: ["Kwid", "Sandero", "Stepway", "Logan", "Duster", "Captur", "Oroch", "Kangoo"],
      Hyundai: ["HB20", "HB20S", "Creta", "Tucson", "i30"],
      Toyota: ["Etios", "Yaris", "Corolla", "Corolla Cross", "Hilux"],
      Ford: ["Ka", "Ka Sedan", "Fiesta", "Focus", "EcoSport", "Ranger"],
      Nissan: ["March", "Versa", "Sentra", "Kicks", "Frontier"],
      Honda: ["Fit", "City", "Civic", "HR-V", "WR-V"],
      Jeep: ["Renegade", "Compass", "Commander"],
      Peugeot: ["207", "208", "2008", "308"],
      "Citroën": ["C3", "C4 Cactus", "Aircross"],
      "Caoa Chery": ["Tiggo 5x", "Tiggo 7", "Tiggo 8", "Arrizo 6"],
      BYD: ["Dolphin", "Dolphin Mini", "Seal", "Song Plus", "Yuan Plus"]
    },
    "Caminhão": {
      Volkswagen: ["Delivery Express", "Delivery 9.170", "Delivery 11.180"],
      "Mercedes-Benz": ["Accelo 815", "Accelo 1016", "Atego", "Sprinter"],
      Iveco: ["Daily"],
      Hyundai: ["HR"],
      Kia: ["Bongo"],
      Fiat: ["Ducato"],
      Renault: ["Master"],
      Peugeot: ["Boxer"],
      "Citroën": ["Jumper"],
      Ford: ["Cargo"]
    }
  };
  Object.keys(lista).forEach(function (tipo) {
    Object.keys(lista[tipo]).forEach(function (marca) { Object.freeze(lista[tipo][marca]); });
    Object.freeze(lista[tipo]);
  });
  window.CATALOGO_VEICULOS = Object.freeze(lista);
})();
