-- Horarios y qué llevar de cada ficha de la web ("Información importante"), para mostrarlos en la propuesta día por día.
-- JSON {"horarios": [...], "llevar": [...]}. (La columna también la agrega sola ct-esquema-edad.js.)
ALTER TABLE ct_web_productos ADD COLUMN info TEXT;
