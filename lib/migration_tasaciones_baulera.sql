-- Baulera pasa de amenitie a campo propio (Sí/No), junto a Cochera.
ALTER TABLE tasaciones ADD COLUMN IF NOT EXISTS baulera BOOLEAN DEFAULT FALSE;

-- Tasaciones viejas que la tenían como amenitie: se pasa al campo y se quita de la lista.
UPDATE tasaciones
SET baulera = TRUE
WHERE amenities @> '["Baulera"]'::jsonb;
UPDATE tasaciones
SET amenities = amenities - 'Baulera'
WHERE amenities @> '["Baulera"]'::jsonb;
