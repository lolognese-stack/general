-- Sofía: condiciones de pago del 31/12/2026 (saldo hasta 20 días antes; tarjeta 6 % solo sobre lo pagado con tarjeta).
-- Cambia un texto que ya está en uso: correr SOLO con el OK de Lorenzo.
--   npx wrangler d1 execute crm-plantilla --remote --file crm/seed-setter-condiciones-pago.sql
-- Si el texto se editó después del 31/12/2026, el replace() no encuentra la frase y no cambia nada.
UPDATE setter_conocimiento
   SET contenido = replace(replace(contenido,
         'El otro 50 % se paga al llegar a Cusco, antes de empezar los tours. También se puede pagar el 100 % al reservar.',
         'El otro 50 % se paga hasta 20 días antes de empezar el viaje. También se puede pagar el 100 % al reservar. Si viaja en menos de 20 días, se paga el 100 % al reservar. Si el cliente dice que su propuesta pone que el saldo se paga al llegar a Cusco, no lo corrijas: se respeta lo que dice su propuesta y deriva.'),
         'La tarjeta tiene 6 % de recargo; los otros no.',
         'La tarjeta suma 6 %, solo sobre lo que paga con tarjeta; los otros no.'),
       actualizado_en = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 WHERE titulo = 'Cómo se reserva y se paga'
   AND instr(contenido, 'se paga al llegar a Cusco, antes de empezar los tours') > 0;   -- D1 no acepta un LIKE de más de 50 bytes
