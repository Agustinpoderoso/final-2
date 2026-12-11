<?php
/**
 * Se ejecuta UNA sola vez desde el navegador: http://localhost/morphi/crear_usuarios.php
 * Crea la tabla "usuarios" y los 3 usuarios de ejemplo con la contraseña ENCRIPTADA (hash).
 * Después de usarlo, borrá este archivo.
 */
require __DIR__ . '/config.php';
$pdo = new PDO('mysql:host=' . DB_HOST . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS,
               [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);

$pdo->exec("CREATE TABLE IF NOT EXISTS usuarios (
    id         INT AUTO_INCREMENT PRIMARY KEY,
    usuario    VARCHAR(40)  NOT NULL UNIQUE,
    clave_hash VARCHAR(255) NOT NULL,
    rol        ENUM('mozo','cajero','cocina') NOT NULL
) ENGINE=InnoDB");

if ($pdo->query('SELECT COUNT(*) FROM usuarios')->fetchColumn() > 0) {
    exit('Los usuarios ya estaban creados. Podés borrar este archivo.');
}

$usuarios = [
    ['mozo',   'mozo123',   'mozo'],
    ['cajero', 'cajero123', 'cajero'],
    ['cocina', 'cocina123', 'cocina'],
];
$insertar = $pdo->prepare('INSERT INTO usuarios (usuario, clave_hash, rol) VALUES (?, ?, ?)');
foreach ($usuarios as [$nombre, $clave, $rol]) {
    $insertar->execute([$nombre, password_hash($clave, PASSWORD_DEFAULT), $rol]);   // nunca se guarda la clave en texto plano
}
echo 'Listo. Usuarios creados: mozo/mozo123, cajero/cajero123, cocina/cocina123. Ahora borrá este archivo.';
