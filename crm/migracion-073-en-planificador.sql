-- 073: el estado "Por definir" pasa a llamarse "En planificador", y las piezas
-- que estaban en "IDEA" dentro del Planificador también. Desde ahora "IDEA" no
-- es un estado de pieza: elegirlo devuelve la pieza a la pestaña Ideas.
UPDATE piezas SET estado = 'En planificador' WHERE estado IN ('IDEA', 'Por definir');
