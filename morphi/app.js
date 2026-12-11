'use strict';
/* =====================================================
   MORPHI WEB - Lógica del navegador
   Índice: 1 Configuración · 2 Estado · 3 Utilidades · 4 Servidor
           5 Salón · 6 Caja · 7 Cocina · 8 Navegación · 9 Sesión y roles · 10 Inicio
   ===================================================== */

/* ---------- 1. CONFIGURACIÓN ---------- */
const API_URL = 'api.php';
const REFRESCO_SALON_MS  = 5000;
const REFRESCO_COCINA_MS = 3000;

/* Distribución del salón: posición (x, y en % del plano), forma y cantidad de sillas de cada mesa.
   Para mover o cambiar una mesa, editá solo esta tabla. */
const DISTRIBUCION = {
  1:  { x: 10, y: 30, forma: 'cuadrada',    sillas: 2 },   // junto a los ventanales
  2:  { x: 10, y: 54, forma: 'cuadrada',    sillas: 2 },
  3:  { x: 10, y: 78, forma: 'cuadrada',    sillas: 2 },
  4:  { x: 34, y: 38, forma: 'redonda',     sillas: 4 },   // centro del salón
  5:  { x: 58, y: 38, forma: 'redonda',     sillas: 4 },
  6:  { x: 34, y: 70, forma: 'redonda',     sillas: 4 },
  7:  { x: 58, y: 70, forma: 'redonda',     sillas: 4 },
  8:  { x: 86, y: 33, forma: 'rectangular', sillas: 4 },   // pared derecha
  9:  { x: 86, y: 58, forma: 'rectangular', sillas: 4 },
  10: { x: 86, y: 83, forma: 'rectangular', sillas: 4 },
};

/* ---------- 2. ESTADO ---------- */
const estado = {
  productos: [],
  usuario: null,
  mesaDelPedido: null,
  temporizador: null,
};

/* ---------- 3. UTILIDADES ---------- */
const $ = id => document.getElementById(id);

function formatearDinero(numero) {
  return '$' + Number(numero).toLocaleString('es-AR', { minimumFractionDigits: 2 });
}

// Crea un elemento usando textContent (evita inyectar HTML).
function crearElemento(etiqueta, texto, clase) {
  const elemento = document.createElement(etiqueta);
  if (texto != null) elemento.textContent = texto;
  if (clase) elemento.className = clase;
  return elemento;
}

function mostrarAviso(texto, esExito = false) {
  const aviso = crearElemento('div', texto, 'aviso ' + (esExito ? 'exito' : 'error'));
  document.body.append(aviso);
  setTimeout(() => aviso.remove(), 3500);
}

/* ---------- 4. COMUNICACIÓN CON EL SERVIDOR ---------- */
async function pedirAlServidor(accion, { metodo = 'GET', datos, params = '' } = {}) {
  const respuesta = await fetch(`${API_URL}?accion=${accion}${params}`, {
    method: metodo,
    headers: datos ? { 'Content-Type': 'application/json' } : {},
    body: datos ? JSON.stringify(datos) : undefined,
  });
  const texto = await respuesta.text();
  let resultado;
  try { resultado = JSON.parse(texto); }
  catch (error) {                                   // PHP devolvió algo que no es JSON (warning, error, HTML...)
    throw new Error('Respuesta inválida del servidor: ' + texto.replace(/<[^>]*>/g, ' ').trim().slice(0, 250));
  }
  if (respuesta.status === 401 && accion !== 'login') mostrarLogin();    // sesión vencida o sin iniciar
  if (!respuesta.ok) throw new Error(resultado.error || 'No hay conexión con el servidor.');
  return resultado;
}

/* ---------- 5. VISTA SALÓN ---------- */
// Calcula dónde van las sillas alrededor de una mesa (en % del tamaño de la mesa).
function calcularSillas(forma, cantidad) {
  if (forma === 'redonda') {
    return Array.from({ length: cantidad }, (_, i) => {
      const angulo = (2 * Math.PI * i) / cantidad - Math.PI / 2;
      return { x: 50 + 64 * Math.cos(angulo), y: 50 + 64 * Math.sin(angulo) };
    });
  }
  if (cantidad === 2) return [{ x: -22, y: 50 }, { x: 122, y: 50 }];   // mesa chica: una silla a cada lado
  const arriba = Math.ceil(cantidad / 2), abajo = Math.floor(cantidad / 2);
  const fila = (n, y) => Array.from({ length: n }, (_, i) => ({ x: ((i + 1) / (n + 1)) * 100, y }));
  return [...fila(arriba, -30), ...fila(abajo, 130)];
}

function crearMesa(mesa) {
  const diseno = DISTRIBUCION[mesa.numero];                    // si no está en la tabla, va a "mesas extra"
  const forma = diseno ? diseno.forma : 'redonda';
  const boton = crearElemento('button', null, `mesa ${mesa.estado} ${forma}` + (diseno ? '' : ' extra'));
  boton.title = mesa.estado === 'libre' ? 'Libre: tocá para cargar un pedido' : 'Ocupada: tocá para cobrar';
  if (diseno) { boton.style.left = diseno.x + '%'; boton.style.top = diseno.y + '%'; }

  calcularSillas(forma, diseno ? diseno.sillas : 4).forEach(pos => {
    const silla = crearElemento('span', null, 'silla');
    silla.style.left = pos.x + '%';
    silla.style.top  = pos.y + '%';
    boton.append(silla);
  });
  boton.append(
    crearElemento('strong', mesa.numero),
    crearElemento('small', mesa.estado === 'libre' ? 'Libre' : 'Ocupada')
  );
  boton.onclick = () => alHacerClicEnMesa(mesa);
  return boton;
}

async function cargarMapaDeMesas() {
  const mesas = await pedirAlServidor('mesas');
  const plano = $('mapa-mesas'), extras = $('mesas-extra');
  plano.replaceChildren();
  extras.replaceChildren();

  mesas.forEach(mesa => (DISTRIBUCION[mesa.numero] ? plano : extras).append(crearMesa(mesa)));

  $('contador-libres').textContent   = mesas.filter(m => m.estado === 'libre').length;
  $('contador-ocupadas').textContent = mesas.filter(m => m.estado === 'ocupada').length;
}

function alHacerClicEnMesa(mesa) {
  if (mesa.estado === 'libre') abrirVentanaDePedido(mesa);
  else mostrarAviso('Mesa ocupada. La cuenta la cobra el cajero.');
}

function abrirVentanaDePedido(mesa) {
  estado.mesaDelPedido = mesa;
  $('titulo-pedido').textContent = 'Pedido – Mesa ' + mesa.numero;

  const lista = $('lista-productos');
  lista.replaceChildren();
  estado.productos.forEach(producto => {
    const fila = crearElemento('div', null, 'fila');
    const info = crearElemento('div', null, 'producto-info');
    info.append(crearElemento('strong', producto.nombre), crearElemento('small', formatearDinero(producto.precio)));
    fila.append(info);

    const cantidad = crearElemento('input');
    cantidad.type = 'number';
    cantidad.min = 0;
    cantidad.value = 0;
    cantidad.dataset.productoId = producto.id;
    fila.append(cantidad);
    lista.append(fila);
  });
  $('ventana-pedido').showModal();
}

function leerItemsSeleccionados() {
  return [...$('lista-productos').querySelectorAll('input')]
    .map(campo => ({ producto_id: Number(campo.dataset.productoId), cantidad: parseInt(campo.value) || 0 }))
    .filter(item => item.cantidad > 0);
}

async function enviarPedido() {
  const items = leerItemsSeleccionados();
  if (!items.length) return mostrarAviso('Seleccioná al menos un producto.');   // validación en pantalla

  try {
    await pedirAlServidor('enviar_pedido', { metodo: 'POST', datos: { mesa_id: estado.mesaDelPedido.id, items } });
    $('ventana-pedido').close();
    mostrarAviso('Pedido enviado a cocina', true);
  } catch (error) {
    mostrarAviso(error.message);
  }
  cargarMapaDeMesas();
}

/* ---------- 6. VISTA CAJA ---------- */
async function cargarSelectorDeMesas(mesaPreseleccionada) {
  const mesas = await pedirAlServidor('mesas');
  const selector = $('selector-mesa');
  const seleccionPrevia = selector.value;
  selector.replaceChildren(new Option('-- elegir mesa --', ''));
  mesas.filter(mesa => mesa.estado === 'ocupada')
       .forEach(mesa => selector.append(new Option('Mesa ' + mesa.numero, mesa.id)));

  selector.value = mesaPreseleccionada || seleccionPrevia;   // si esa mesa ya no está, queda vacío
  await mostrarCuenta();
}

async function mostrarCuenta() {
  const contenedor = $('detalle-cuenta');
  contenedor.replaceChildren();
  $('boton-cobrar').classList.add('oculto');
  const mesaId = $('selector-mesa').value;
  if (!mesaId) return;

  try {
    const cuenta = await pedirAlServidor('cuenta', { params: '&mesa=' + mesaId });
    cuenta.items.forEach(item => {
      const fila = crearElemento('div', null, 'fila');
      fila.append(
        crearElemento('span', `${item.cantidad} × ${item.nombre} a ${formatearDinero(item.precio_unitario)}`),
        crearElemento('b', formatearDinero(item.subtotal))
      );
      contenedor.append(fila);
    });
    contenedor.append(crearElemento('div', 'Total: ' + formatearDinero(cuenta.total), 'total'));
    $('boton-cobrar').classList.remove('oculto');
  } catch (error) {
    mostrarAviso(error.message);
  }
}

async function cobrarMesa() {
  try {
    await pedirAlServidor('cobrar', { metodo: 'POST', datos: { mesa_id: Number($('selector-mesa').value) } });
    mostrarAviso('Cobrado. Mesa liberada.', true);
    await cargarSelectorDeMesas();
  } catch (error) {
    mostrarAviso(error.message);
  }
}

/* ---------- 7. VISTA COCINA ---------- */
async function cargarColaDeCocina() {
  const platos = await pedirAlServidor('cocina');
  const cola = $('cola-cocina');
  cola.replaceChildren();

  if (!platos.length) cola.append(crearElemento('p', 'Todo al día · sin pedidos pendientes', 'sin-pedidos'));

  platos.forEach(plato => {
    const hora = plato.creado_en.slice(11, 16);
    const tarjeta = crearElemento('div', null, 'tarjeta tarjeta-plato');

    const info = crearElemento('div', null, 'plato-info');
    info.append(
      crearElemento('span', 'Mesa ' + plato.mesa, 'insignia'),
      crearElemento('strong', `${plato.cantidad} × ${plato.nombre}`, 'plato-nombre'),
      crearElemento('small', 'Pedido a las ' + hora + ' hs')
    );

    const botonListo = crearElemento('button', '✓ Listo', 'boton boton-ok boton-grande');
    botonListo.onclick = () => marcarPlatoListo(plato.id);
    tarjeta.append(info, botonListo);
    cola.append(tarjeta);
  });
}

async function marcarPlatoListo(id) {
  try {
    await pedirAlServidor('marcar_listo', { metodo: 'POST', datos: { id } });
    cargarColaDeCocina();
  } catch (error) {
    mostrarAviso(error.message);
  }
}

/* ---------- 8. NAVEGACIÓN ENTRE VISTAS ---------- */
// Qué hacer al entrar a cada vista y cada cuánto refrescarla.
const vistas = {
  salon:  { cargar: cargarMapaDeMesas,               refresco: REFRESCO_SALON_MS },
  caja:   { cargar: cargarSelectorDeMesas,           refresco: REFRESCO_SALON_MS },
  cocina: { cargar: cargarColaDeCocina,              refresco: REFRESCO_COCINA_MS },
};

function irAVista(nombre, parametro) {
  clearInterval(estado.temporizador);

  document.querySelectorAll('.vista').forEach(v => v.classList.toggle('activa', v.id === 'vista-' + nombre));
  document.querySelectorAll('#menu button').forEach(b => b.classList.toggle('activo', b.dataset.vista === nombre));

  const { cargar, refresco } = vistas[nombre];
  cargar(parametro).catch(error => mostrarAviso(error.message));
  if (refresco) estado.temporizador = setInterval(() => cargar().catch(() => {}), refresco);
}

/* ---------- 9. SESIÓN Y ROLES ---------- */
// Qué pantallas ve cada rol (el servidor lo vuelve a controlar: esto es solo para la pantalla).
const VISTAS_POR_ROL = { mozo: ['salon'], cajero: ['caja'], cocina: ['cocina'] };

function mostrarLogin() {
  clearInterval(estado.temporizador);
  estado.usuario = null;
  document.querySelectorAll('.vista').forEach(v => v.classList.toggle('activa', v.id === 'vista-login'));
  $('menu').classList.add('oculto');
  $('usuario-actual').classList.add('oculto');
  $('campo-clave').value = '';
}

async function entrarComoRol(sesion) {
  estado.usuario = sesion;
  const permitidas = VISTAS_POR_ROL[sesion.rol];
  if (!permitidas) throw new Error('El servidor no devolvió un rol válido.');

  document.querySelectorAll('#menu button')
    .forEach(b => b.classList.toggle('oculto', !permitidas.includes(b.dataset.vista)));
  $('menu').classList.toggle('oculto', permitidas.length < 2);       // con una sola pantalla no hace falta menú
  $('nombre-usuario').textContent = `${sesion.usuario} · ${sesion.rol}`;
  $('usuario-actual').classList.remove('oculto');

  if (sesion.rol === 'mozo') {                                        // solo el mozo necesita los productos
    try { estado.productos = await pedirAlServidor('productos'); }
    catch (error) { mostrarAviso(error.message); }
  }
  irAVista(permitidas[0]);
}

async function iniciarSesion(evento) {
  evento.preventDefault();
  try {
    const sesion = await pedirAlServidor('login', {
      metodo: 'POST',
      datos: { usuario: $('campo-usuario').value.trim(), clave: $('campo-clave').value },
    });
    await entrarComoRol(sesion);
  } catch (error) {
    mostrarAviso(error.message);
  }
}

async function cerrarSesion() {
  try { await pedirAlServidor('logout', { metodo: 'POST' }); } catch (error) { /* igual salimos */ }
  mostrarLogin();
}

/* ---------- 10. INICIO ---------- */
function conectarEventos() {
  document.querySelectorAll('#menu button').forEach(b => b.onclick = () => irAVista(b.dataset.vista));
  $('formulario-login').onsubmit = iniciarSesion;
  $('boton-salir').onclick       = cerrarSesion;
  $('boton-enviar').onclick      = enviarPedido;
  $('boton-cancelar').onclick    = () => $('ventana-pedido').close();
  $('selector-mesa').onchange    = mostrarCuenta;
  $('boton-cobrar').onclick      = cobrarMesa;
}

async function iniciar() {
  conectarEventos();
  try {
    const sesion = await pedirAlServidor('sesion');                   // ¿ya había alguien logueado?
    if (sesion.rol) await entrarComoRol(sesion); else mostrarLogin();
  } catch (error) {
    mostrarLogin();
    mostrarAviso(error.message);
  }
}

iniciar();
