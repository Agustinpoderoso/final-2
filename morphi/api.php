<?php
/**
 * MORPHI WEB - Backend (API en JSON)
 * Uso: api.php?accion=NOMBRE
 *
 * Acciones:  login | logout | sesion | mesas | productos | enviar_pedido | cocina | marcar_listo | cuenta | cobrar
 * Cada acción indica qué ROLES pueden usarla (ver tabla de rutas al final).
 */
require __DIR__ . '/config.php';
header('Content-Type: application/json; charset=utf-8');
session_start();   // activa las sesiones: PHP recuerda quién está logueado

/* ============ 1. HERRAMIENTAS ============ */

function db(): PDO {
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        ]);
    }
    return $pdo;
}

function responder($datos, int $codigo = 200): void {
    http_response_code($codigo);
    echo json_encode($datos);
    exit;
}

function fallar(string $mensaje, int $codigo = 400): void {
    responder(['error' => $mensaje], $codigo);
}

function leer_json(): array {
    return json_decode(file_get_contents('php://input'), true) ?? [];
}

/** Ejecuta $funcion dentro de una transacción: si algo falla, se deshace todo. */
function en_transaccion(callable $funcion) {
    $pdo = db();
    $pdo->beginTransaction();
    try {
        $resultado = $funcion($pdo);
        $pdo->commit();
        return $resultado;
    } catch (Throwable $e) {
        if ($pdo->inTransaction()) $pdo->rollBack();
        throw $e;
    }
}

/** Bloquea la fila de la mesa y devuelve su estado (o null si no existe). */
function estado_de_mesa_bloqueada(PDO $pdo, int $mesaId): ?string {
    $q = $pdo->prepare('SELECT estado FROM mesas WHERE id = ? FOR UPDATE');
    $q->execute([$mesaId]);
    $estado = $q->fetchColumn();
    return $estado === false ? null : $estado;
}

/** Detalle de la cuenta + TOTAL calculado con SUM en SQL. */
function calcular_cuenta(PDO $pdo, int $mesaId): array {
    $detalle = $pdo->prepare(
        "SELECT p.nombre, d.cantidad, d.precio_unitario,
                d.cantidad * d.precio_unitario AS subtotal
         FROM detalle_pedidos d
         JOIN pedidos pe  ON pe.id = d.pedido_id
         JOIN productos p ON p.id  = d.producto_id
         WHERE pe.mesa_id = ? AND pe.estado = 'abierto'
         ORDER BY d.id");
    $detalle->execute([$mesaId]);

    $total = $pdo->prepare(
        "SELECT COALESCE(SUM(d.cantidad * d.precio_unitario), 0)
         FROM detalle_pedidos d
         JOIN pedidos pe ON pe.id = d.pedido_id
         WHERE pe.mesa_id = ? AND pe.estado = 'abierto'");
    $total->execute([$mesaId]);

    return ['items' => $detalle->fetchAll(), 'total' => $total->fetchColumn()];
}

/* ============ 2. ACCIONES ============ */

function accion_mesas(): void {
    responder(db()->query('SELECT id, numero, estado FROM mesas ORDER BY numero')->fetchAll());
}

function accion_productos(): void {
    responder(db()->query('SELECT id, nombre, precio FROM productos WHERE activo = 1 ORDER BY nombre')->fetchAll());
}

function accion_enviar_pedido(): void {
    $datos   = leer_json();
    $mesaId  = (int)($datos['mesa_id'] ?? 0);
    $items   = array_values(array_filter($datos['items'] ?? [], fn($i) => (int)($i['cantidad'] ?? 0) > 0));

    if (!$items) fallar('Seleccioná al menos un producto.');            // validación: comanda vacía

    en_transaccion(function (PDO $pdo) use ($mesaId, $items) {
        $estado = estado_de_mesa_bloqueada($pdo, $mesaId);
        if ($estado === null)    throw new RuntimeException('La mesa no existe.', 404);
        if ($estado !== 'libre') throw new RuntimeException('La mesa no está libre.', 409);

        $pdo->prepare('INSERT INTO pedidos (mesa_id) VALUES (?)')->execute([$mesaId]);
        $pedidoId = $pdo->lastInsertId();

        // El precio se toma SIEMPRE de la base de datos, nunca del navegador.
        $insertar = $pdo->prepare(
            'INSERT INTO detalle_pedidos (pedido_id, producto_id, cantidad, precio_unitario)
             SELECT ?, id, ?, precio FROM productos WHERE id = ? AND activo = 1');
        foreach ($items as $item) {
            $insertar->execute([$pedidoId, (int)$item['cantidad'], (int)$item['producto_id']]);
            if ($insertar->rowCount() === 0) throw new RuntimeException('Producto inválido.', 400);
        }

        $pdo->prepare("UPDATE mesas SET estado = 'ocupada' WHERE id = ?")->execute([$mesaId]);
    });
    responder(['ok' => true], 201);
}

function accion_cocina(): void {
    responder(db()->query(
        "SELECT d.id, m.numero AS mesa, p.nombre, d.cantidad, d.creado_en
         FROM detalle_pedidos d
         JOIN pedidos pe  ON pe.id = d.pedido_id
         JOIN mesas m     ON m.id  = pe.mesa_id
         JOIN productos p ON p.id  = d.producto_id
         WHERE d.estado = 'pendiente'
         ORDER BY d.creado_en ASC, d.id ASC")->fetchAll());
}

function accion_marcar_listo(): void {
    $id = (int)(leer_json()['id'] ?? 0);
    db()->prepare("UPDATE detalle_pedidos SET estado = 'listo' WHERE id = ?")->execute([$id]);
    responder(['ok' => true]);
}

function accion_cuenta(): void {
    $cuenta = calcular_cuenta(db(), (int)($_GET['mesa'] ?? 0));
    if (!$cuenta['items']) fallar('La mesa no tiene consumos para facturar.');   // validación: mesa vacía
    responder($cuenta);
}

function accion_cobrar(): void {
    $mesaId = (int)(leer_json()['mesa_id'] ?? 0);

    en_transaccion(function (PDO $pdo) use ($mesaId) {
        $estado = estado_de_mesa_bloqueada($pdo, $mesaId);
        if ($estado !== 'ocupada' || !calcular_cuenta($pdo, $mesaId)['items'])
            throw new RuntimeException('No se puede facturar una mesa vacía.', 400);

        $pdo->prepare("UPDATE pedidos SET estado = 'pagado', pagado_en = NOW()
                       WHERE mesa_id = ? AND estado = 'abierto'")->execute([$mesaId]);
        $pdo->prepare("UPDATE mesas SET estado = 'libre' WHERE id = ?")->execute([$mesaId]);
    });
    responder(['ok' => true]);
}

/* ============ 2b. SESIÓN (login / logout) ============ */

function accion_login(): void {
    $datos   = leer_json();
    $usuario = trim($datos['usuario'] ?? '');
    $clave   = $datos['clave'] ?? '';

    $q = db()->prepare('SELECT usuario, clave_hash, rol FROM usuarios WHERE usuario = ?');
    $q->execute([$usuario]);
    $fila = $q->fetch();

    // password_verify compara la clave escrita contra el hash guardado
    if (!$fila || !password_verify($clave, $fila['clave_hash'])) {
        fallar('Usuario o contraseña incorrectos.', 401);
    }
    session_regenerate_id(true);                 // evita robo de sesión
    $_SESSION['usuario'] = $fila['usuario'];
    $_SESSION['rol']     = $fila['rol'];
    responder(['usuario' => $fila['usuario'], 'rol' => $fila['rol']]);
}

function accion_logout(): void {
    $_SESSION = [];
    session_destroy();
    responder(['ok' => true]);
}

function accion_sesion(): void {                 // el navegador pregunta: ¿quién está logueado?
    responder(['usuario' => $_SESSION['usuario'] ?? null, 'rol' => $_SESSION['rol'] ?? null]);
}

/* ============ 3. TABLA DE RUTAS ============ */
// accion => [método HTTP, función, roles permitidos (null = pública)]
$rutas = [
    'login'         => ['POST', 'accion_login',         null],
    'logout'        => ['POST', 'accion_logout',        null],
    'sesion'        => ['GET',  'accion_sesion',        null],
    'mesas'         => ['GET',  'accion_mesas',         ['mozo', 'cajero']],
    'productos'     => ['GET',  'accion_productos',     ['mozo']],
    'enviar_pedido' => ['POST', 'accion_enviar_pedido', ['mozo']],
    'cocina'        => ['GET',  'accion_cocina',        ['cocina']],
    'marcar_listo'  => ['POST', 'accion_marcar_listo',  ['cocina']],
    'cuenta'        => ['GET',  'accion_cuenta',        ['cajero']],
    'cobrar'        => ['POST', 'accion_cobrar',        ['cajero']],
];

$accion = $_GET['accion'] ?? '';
if (!isset($rutas[$accion])) fallar('Acción desconocida.', 404);
[$metodo, $funcion, $roles] = $rutas[$accion];

if ($_SERVER['REQUEST_METHOD'] !== $metodo) fallar('Método no permitido.', 405);

// CONTROL DE ACCESO: lo decide el SERVIDOR, aunque alguien manipule el navegador
if ($roles !== null) {
    if (empty($_SESSION['rol']))                      fallar('Tenés que iniciar sesión.', 401);
    if (!in_array($_SESSION['rol'], $roles, true))    fallar('No tenés permiso para esta acción.', 403);
}

try {
    $funcion();
} catch (PDOException $e) {                     // errores de MySQL (tabla inexistente, base apagada, etc.)
    error_log($e->getMessage());
    fallar('Error de base de datos. Revisá que MySQL esté encendido y que hayas ejecutado crear_usuarios.php.', 500);
} catch (RuntimeException $e) {                 // errores de negocio con mensaje claro
    $codigo = (int)$e->getCode();
    fallar($e->getMessage(), $codigo >= 400 ? $codigo : 400);
} catch (Throwable $e) {                        // cualquier otro error inesperado
    error_log($e->getMessage());
    fallar('Error del servidor.', 500);
}
