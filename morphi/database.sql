-- =====================================================
-- MORPHI WEB - Base de datos
-- Importar en phpMyAdmin (pestaña "Importar")
-- =====================================================
CREATE DATABASE IF NOT EXISTS morphi CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE morphi;

DROP TABLE IF EXISTS detalle_pedidos;
DROP TABLE IF EXISTS usuarios;
DROP TABLE IF EXISTS pedidos;
DROP TABLE IF EXISTS productos;
DROP TABLE IF EXISTS mesas;

-- ---------- ESTRUCTURA ----------
CREATE TABLE mesas (
  id     INT AUTO_INCREMENT PRIMARY KEY,
  numero INT NOT NULL UNIQUE,
  estado ENUM('libre','ocupada') NOT NULL DEFAULT 'libre'
) ENGINE=InnoDB;

CREATE TABLE productos (
  id     INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL,
  precio DECIMAL(10,2) NOT NULL CHECK (precio >= 0),
  activo TINYINT(1) NOT NULL DEFAULT 1
) ENGINE=InnoDB;

CREATE TABLE pedidos (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  mesa_id   INT NOT NULL,
  estado    ENUM('abierto','pagado') NOT NULL DEFAULT 'abierto',
  creado_en DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  pagado_en DATETIME NULL,
  FOREIGN KEY (mesa_id) REFERENCES mesas(id)
) ENGINE=InnoDB;

CREATE TABLE detalle_pedidos (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  pedido_id       INT NOT NULL,
  producto_id     INT NOT NULL,
  cantidad        INT NOT NULL CHECK (cantidad > 0),
  precio_unitario DECIMAL(10,2) NOT NULL,   -- se copia de productos.precio al pedir
  estado          ENUM('pendiente','listo') NOT NULL DEFAULT 'pendiente',
  creado_en       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (pedido_id)   REFERENCES pedidos(id),
  FOREIGN KEY (producto_id) REFERENCES productos(id)
) ENGINE=InnoDB;

CREATE TABLE usuarios (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  usuario    VARCHAR(40)  NOT NULL UNIQUE,
  clave_hash VARCHAR(255) NOT NULL,          -- contraseña encriptada (password_hash)
  rol        ENUM('mozo','cajero','cocina') NOT NULL
) ENGINE=InnoDB;
-- Los usuarios se cargan ejecutando crear_usuarios.php (para que la clave quede encriptada).

-- ---------- DATOS INICIALES ----------
INSERT INTO mesas (numero) VALUES (1),(2),(3),(4),(5),(6),(7),(8),(9),(10);

INSERT INTO productos (nombre, precio) VALUES
 ('Milanesa con fritas',      9500.00),
 ('Gaseosa',                  2500.00),
 ('Cerveza',                  3500.00),
 ('Rabas',                   12000.00),
 ('Ravioles',                 8800.00),
 ('Flan con dulce de leche',  4000.00),
 ('Café',                     2000.00),
 ('Agua mineral',             1800.00);

-- ---------- CONSULTAS CLAVE (las usa api.php) ----------
-- Cola de cocina (más viejo primero):
--   SELECT d.id, m.numero, p.nombre, d.cantidad, d.creado_en
--   FROM detalle_pedidos d JOIN pedidos pe ON pe.id=d.pedido_id
--   JOIN mesas m ON m.id=pe.mesa_id JOIN productos p ON p.id=d.producto_id
--   WHERE d.estado='pendiente' ORDER BY d.creado_en, d.id;
-- Total de una mesa (SUM en SQL):
--   SELECT SUM(d.cantidad*d.precio_unitario) FROM detalle_pedidos d
--   JOIN pedidos pe ON pe.id=d.pedido_id WHERE pe.mesa_id=1 AND pe.estado='abierto';
