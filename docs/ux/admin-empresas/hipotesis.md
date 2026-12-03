# Supuestos sin validar · Empresas en el admin

| ID | Supuesto | Cómo se valida |
|---|---|---|
| H-01 | Al cambiar la empresa de un evaluador, sus llamadas tomadas o en revisión de la empresa anterior deberían volver a la cola (hoy `set_account_company` no las libera) | Johannes / backend antes de implementar |
| H-02 | Habrá pocas empresas (< 10) en el corto plazo: basta un select sin búsqueda | Revisar cuando pase de 10 |
| H-03 | El buscador de Empresas solo hace falta con más de 8 empresas | Igual que H-02 |
| H-04 | 80 caracteres alcanzan para el nombre de una empresa | Backend no valida largo; alinear si se agrega límite |
| H-05 | El admin suele invitar varias personas seguidas de la misma empresa (recordar la última elegida en la sesión ayuda) | Observación de uso |
| H-06 | Cambiar la empresa de un supervisor no debería mover a sus evaluadores en bloque (se avisa, no se automatiza) | Johannes |
