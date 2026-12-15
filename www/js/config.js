/*
 * CONFIGURACIÓN DE LA RADIO
 * -------------------------
 * Este es el único archivo que necesitas tocar para personalizar la radio.
 * Cambia los textos entre comillas, guarda y sube los cambios a GitHub.
 */
window.RADIO_CONFIG = {
  // Nombre de la radio (aparece grande arriba y en el móvil)
  name: "Luz del Sábado",

  // Frase corta debajo del nombre
  tagline: "Radio cristiana de la Iglesia de Dios (Séptimo Día)",

  // Dirección pública de la página (la que se comparte desde la app de Android)
  siteUrl: "https://jpreston65p-ux.github.io/radio-luz-del-sabado/",

  // Caster.fm, plan gratis: la radio suena con el reproductor oficial de Caster.fm
  // (el plan gratis no da dirección directa). Datos del panel de Caster.fm → Widgets.
  caster: {
    publicToken: "29bf426b-5617-4dba-9796-d397bfee63d0",
    channelId: "a3762f66-4534-477d-b667-b22e47a31c45",
    // Para mostrar "En vivo" / "Fuera del aire" (servidor:puerto y montaje de Caster.fm)
    server: "morcast.caster.fm:17844",
    mount: "/ZqTUx",
  },

  // Dirección directa para ESCUCHAR tu radio (planes de pago o Icecast propio).
  // Tiene que empezar por https://   Si la pones, se usa en lugar del reproductor de Caster.fm.
  // Si está vacía y no hay Caster.fm, la página muestra "Pronto al aire".
  stream: "",

  // Señal de PRUEBA en tu propio PC (herramientas/servidor-prueba.py).
  // Solo se usa al abrir la página en este computador (localhost):
  //   - si "stream" y "caster" están vacíos, o
  //   - si añades ?prueba a la dirección: http://localhost:8765/?prueba
  testStream: "http://localhost:8000/radio",

  // Hora a la que empieza y termina el sábado (de viernes a sábado).
  // Si pones la latitud y longitud de tu ciudad, se calcula con la puesta de sol real.
  // Puedes buscarlas en Google Maps: clic derecho sobre tu ciudad → los dos números.
  sabbath: {
    latitude: null,   // ejemplo: -12.0464
    longitude: null,  // ejemplo: -77.0428
    fallbackTime: "18:00", // se usa si no pones latitud y longitud
  },

  // Programación semanal. day: 0=domingo, 1=lunes ... 5=viernes, 6=sábado
  // Puedes poner varios días: days: [1, 2, 3, 4]
  schedule: [
    { days: [1, 2, 3, 4], start: "06:00", end: "07:00", title: "Devocional de la mañana", host: "" },
    { days: [3], start: "19:30", end: "21:00", title: "Estudio bíblico", host: "" },
    { days: [5], start: "18:00", end: "19:30", title: "Recibimiento del sábado", host: "" },
    { days: [6], start: "09:30", end: "11:00", title: "Estudio de la Palabra", host: "" },
    { days: [6], start: "11:00", end: "13:00", title: "Culto de adoración", host: "" },
    { days: [0], start: "16:00", end: "18:00", title: "Himnos y alabanzas", host: "" },
  ],
  // Lo que se muestra cuando no hay ningún programa en ese horario
  defaultProgram: "Himnos y alabanzas",

  // Contacto (déjalo vacío "" para ocultarlo)
  whatsapp: "",   // solo números con código de país, ejemplo: "51987654321"
  email: "",
  facebook: "",   // enlace completo a la página

  // Versículos que se van turnando cada día
  verses: [
    { text: "Acuérdate del día de reposo para santificarlo.", ref: "Éxodo 20:8" },
    { text: "Así que la fe es por el oír, y el oír, por la palabra de Dios.", ref: "Romanos 10:17" },
    { text: "Lámpara es a mis pies tu palabra, y lumbrera a mi camino.", ref: "Salmos 119:105" },
    { text: "Venid a mí todos los que estáis trabajados y cargados, y yo os haré descansar.", ref: "Mateo 11:28" },
    { text: "Por tanto, queda un reposo para el pueblo de Dios.", ref: "Hebreos 4:9" },
    { text: "Jehová es mi pastor; nada me faltará.", ref: "Salmos 23:1" },
    { text: "Cantad alegres a Dios, habitantes de toda la tierra.", ref: "Salmos 100:1" },
  ],
};
