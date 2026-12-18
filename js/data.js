// Datos de ejemplo del panel. Se usan solo la primera vez (o al "Reiniciar demo").
// Cookiemon es el caso propio de prueba; los demás negocios son inventados.
function seedData() {
  let s = 7;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const pick = (a) => a[Math.floor(r() * a.length)];
  const uidSeed = () => Math.floor(r() * 1e9).toString(36);

  const hoy = new Date();
  const mesKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const mes = mesKey(hoy);
  const mesPrev = mesKey(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1));

  const it = (categoria, nombre, precio) => ({ id: uidSeed(), categoria, nombre, precio, disponible: true });
  const pago = (m, monto, metodo = "Transferencia") => ({ id: uidSeed(), mes: m, monto, metodo, fecha: m + "-05" });

  const negocios = [
    {
      id: "cookiemon", nombre: "Cookiemon", slug: "cookiemon", categoria: "Galletas y postres",
      whatsapp: "+593 99 000 0001", contacto: "Caso propio de prueba", color: "#7c3aed",
      estado: "activo", mensualidad: 25, instalacion: 150, alta: mesPrev + "-10",
      menu: [
        it("Galletas", "Clásica con chispas", 1.5), it("Galletas", "Red velvet", 1.75),
        it("Galletas", "Rellena de Nutella", 2.25), it("Cajas", "Caja x6 surtida", 8.5),
        it("Bebidas", "Café americano", 1.25), it("Bebidas", "Leche fría", 1),
      ],
      promos: [{ id: "pr1", titulo: "Bebida gratis", detalle: "Leche fría gratis en pedidos desde $5 por el enlace directo", activa: true }],
      puntos: { activo: true, meta: 8, premio: "1 galleta clásica gratis" },
      pagos: [pago(mesPrev, 25), pago(mes, 25, "De Una")],
    },
    {
      id: "la-esquina-alitas", nombre: "La Esquina Alitas", slug: "la-esquina-alitas", categoria: "Alitas y combos",
      whatsapp: "+593 99 000 0002", contacto: "Dueño (ejemplo)", color: "#ea580c",
      estado: "activo", mensualidad: 30, instalacion: 200, alta: mesPrev + "-15",
      menu: [
        it("Alitas", "6 alitas BBQ", 5.5), it("Alitas", "12 alitas mixtas", 10),
        it("Combos", "Combo personal", 6.75), it("Acompañantes", "Papas fritas", 2),
        it("Acompañantes", "Aros de cebolla", 2.5), it("Bebidas", "Limonada", 1.5),
      ],
      promos: [{ id: "pr2", titulo: "Martes 2x1", detalle: "2x1 en 6 alitas pidiendo por el enlace directo", activa: true }],
      puntos: { activo: true, meta: 10, premio: "6 alitas gratis" },
      pagos: [pago(mesPrev, 30), pago(mes, 30)],
    },
    {
      id: "cafe-andino", nombre: "Café Andino", slug: "cafe-andino", categoria: "Cafetería",
      whatsapp: "+593 99 000 0003", contacto: "Dueña (ejemplo)", color: "#0f766e",
      estado: "activo", mensualidad: 25, instalacion: 150, alta: mesPrev + "-20",
      menu: [
        it("Café", "Capuchino", 2.25), it("Café", "Latte", 2.5), it("Café", "Mocaccino", 2.75),
        it("Panadería", "Empanada de viento", 1.5), it("Panadería", "Humita", 1.75),
        it("Sánduches", "Sánduche de pernil", 3.5),
      ],
      promos: [{ id: "pr3", titulo: "Desayuno andino", detalle: "Café + humita a $3.75 de 7 a 10 am", activa: true }],
      puntos: { activo: true, meta: 10, premio: "1 capuchino gratis" },
      pagos: [pago(mesPrev, 25)],
    },
    {
      id: "tacos-el-guero", nombre: "Tacos El Güero", slug: "tacos-el-guero", categoria: "Comida mexicana",
      whatsapp: "+593 99 000 0004", contacto: "Dueño (ejemplo)", color: "#dc2626",
      estado: "prueba", mensualidad: 25, instalacion: 150, alta: mes + "-02",
      menu: [it("Tacos", "Orden de 3 tacos al pastor", 4.5), it("Tacos", "Quesadilla", 3.75), it("Bebidas", "Agua de jamaica", 1.25)],
      promos: [],
      puntos: { activo: false, meta: 10, premio: "" },
      pagos: [],
    },
  ];

  const clientes = [
    ["Andrea Paredes", "0991112233"], ["Luis Guamán", "0982223344"], ["María José Vallejo", "0973334455"],
    ["Carlos Yépez", "0964445566"], ["Daniela Cevallos", "0955556677"], ["Jorge Lema", "0946667788"],
    ["Paola Naranjo", "0937778899"], ["Diego Silva", "0928889900"],
  ];
  const cantidad = { "cookiemon": 38, "la-esquina-alitas": 55, "cafe-andino": 46, "tacos-el-guero": 6 };

  const pedidos = [];
  let num = 1001;
  for (const n of negocios) {
    for (let i = 0; i < cantidad[n.id]; i++) {
      const dias = r() * (n.estado === "prueba" ? 10 : 28);
      const fecha = new Date(hoy.getTime() - dias * 864e5 - r() * 8 * 36e5);
      const items = [];
      const lineas = 1 + Math.floor(r() * 3);
      for (let k = 0; k < lineas; k++) {
        const p = pick(n.menu);
        items.push({ nombre: p.nombre, cant: 1 + Math.floor(r() * 2), precio: p.precio });
      }
      const total = Math.round(items.reduce((a, x) => a + x.cant * x.precio, 0) * 100) / 100;
      const [cliente, telefono] = pick(clientes);
      const estado = dias < 0.25 ? pick(["nuevo", "preparando"]) : r() < 0.05 ? "cancelado" : "entregado";
      pedidos.push({
        id: "P" + num++, negocioId: n.id, fecha: fecha.toISOString(), cliente, telefono,
        items, total, estado, tipo: r() < 0.55 ? "retiro" : "delivery",
      });
    }
  }
  pedidos.sort((a, b) => b.fecha.localeCompare(a.fecha));

  return {
    version: 1,
    config: { marca: "PideDirecto", dominio: "pidedirecto.ec", comisionApps: 25, cobroPorPedido: 0.1 },
    negocios,
    pedidos,
  };
}
