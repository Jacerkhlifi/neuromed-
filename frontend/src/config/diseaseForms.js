// Définitions des formulaires "Enroll" pour les 4 maladies.
// Générées depuis models/*_meta.json (feature_order + colonnes).
// kind: 'number' = input numérique, 'select' = choix Among values.
// send: 'number' envoie une valeur numérique, 'string' envoie la chaîne brute.

const OPTION_LABELS = {
  yes: 'Oui',
  no: 'Non',
  o: 'Oui',
  '0': 'Non',
  '1': 'Oui',
  female: 'Femme',
  male: 'Homme',
  normal: 'Normal',
  abnormal: 'Anormal',
  present: 'Présent',
  notpresent: 'Absent',
  good: 'Bon',
  poor: 'Mauvais',
  high: 'Élevé',
  low: 'Bas',
};

function num(name, label, min, max, median, step) {
  return { name, label, kind: 'number', min, max, step: step || (Number.isInteger(median) ? 1 : 0.01), defaultValue: median };
}

function sel(name, label, options, defaultValue, send) {
  return {
    name,
    label,
    kind: 'select',
    options: options.map((value) => ({ value, label: OPTION_LABELS[value] || value })),
    defaultValue,
    send: send || 'string',
  };
}

export const ENROLL_DISEASES = [
  { id: 'heart', label: 'Cardiologie' },
  { id: 'diabetes', label: 'Diabète' },
  { id: 'kidney', label: 'Maladie rénale' },
  { id: 'liver', label: 'Foie' },
];

const FORMS = {
  heart: [
    num('age', 'Âge', 29, 77, 55),
    num('trestbps', 'Tension au repos (trestbps)', 94, 200, 130),
    num('chol', 'Cholestérol sérique (chol)', 126, 564, 240),
    num('thalach', 'Fréquence cardiaque max (thalach)', 71, 202, 152),
    num('oldpeak', 'Dépression ST (oldpeak)', 0, 6.2, 0.8, 0.1),
    num('ca', 'Vaisseaux colorés (ca)', 0, 4, 0),
    sel('sex', 'Sexe (sex)', ['0', '1'], '1', 'number'),
    sel('cp', 'Douleur thoracique (cp)', ['0', '1', '2', '3'], '0', 'number'),
    sel('fbs', 'Glycémie à jeun > 120 (fbs)', ['0', '1'], '0', 'number'),
    sel('restecg', 'ECG au repos (restecg)', ['0', '1', '2'], '0', 'number'),
    sel('exang', 'Angine à l’effort (exang)', ['0', '1'], '0', 'number'),
    sel('slope', 'Pente du segment ST (slope)', ['0', '1', '2'], '2', 'number'),
    sel('thal', 'Scintigraphie (thal)', ['0', '1', '2', '3'], '2', 'number'),
  ],
  diabetes: [
    num('bmi', 'IMC (bmi)', 15, 45, 26, 0.1),
    num('sleep', 'Heures de sommeil (sleep)', 4, 11, 7),
    num('soundsleep', 'Sommeil profond (soundsleep)', 0, 11, 5),
    num('pregancies', 'Grossesses (pregancies)', 0, 4, 0),
    sel('age', 'Tranche d’âge (age)', ['less than 40', '40-49', '50-59', '60 or older'], 'less than 40'),
    sel('gender', 'Sexe (gender)', ['female', 'male'], 'male'),
    sel('family_diabetes', 'Antécédent familial de diabète', ['no', 'yes'], 'no'),
    sel('highbp', 'Hypertension (highbp)', ['no', 'yes'], 'no'),
    sel('physicallyactive', 'Activité physique', ['none', 'less than half an hr', 'more than half an hr', 'one hr or more'], 'less than half an hr'),
    sel('smoking', 'Tabac (smoking)', ['no', 'yes'], 'no'),
    sel('alcohol', 'Alcool (alcohol)', ['no', 'yes'], 'no'),
    sel('regularmedicine', 'Traitement régulier', ['no', 'yes'], 'no'),
    sel('junkfood', 'Alimentation (junkfood)', ['occasionally', 'always', 'often', 'very often'], 'occasionally'),
    sel('stress', 'Stress (stress)', ['not at all', 'sometimes', 'always', 'very often'], 'sometimes'),
    sel('bplevel', 'Niveau de tension (bplevel)', ['low', 'normal', 'high'], 'normal'),
    sel('pdiabetes', 'Pré-diabète (pdiabetes)', ['no', 'yes'], 'no'),
    sel('uriationfreq', 'Fréquence urinaire', ['not much', 'quite often'], 'not much'),
  ],
  kidney: [
    num('age', 'Âge', 2, 90, 42),
    num('bp', 'Pression artérielle (bp)', 50, 180, 75),
    num('sg', 'Densité urinaire (sg)', 1.005, 1.025, 1.02, 0.001),
    num('al', 'Albumine (al)', 0, 5, 0),
    num('su', 'Sucre urinaire (su)', 0, 5, 0),
    num('bgr', 'Glycémie (bgr)', 22, 490, 95),
    num('bu', 'Urée (bu)', 1.5, 391, 26, 0.1),
    num('sc', 'Créatinine (sc)', 0.4, 76, 0.9, 0.1),
    num('sod', 'Sodium (sod)', 4.5, 163, 140, 0.5),
    num('pot', 'Potassium (pot)', 2.5, 47, 4.3, 0.1),
    num('hemo', 'Hémoglobine (hemo)', 3.1, 17.8, 14.8, 0.1),
    num('pcv', 'Hématocrite (pcv)', 9, 54, 44),
    num('wc', 'Leucocytes (wc)', 2200, 26400, 7200),
    num('rc', 'Hématies (rc)', 2.1, 8, 5.0, 0.1),
    sel('rbc', 'Globules rouges (rbc)', ['normal', 'abnormal'], 'normal'),
    sel('pc', 'Cellules épithéliales (pc)', ['normal', 'abnormal'], 'normal'),
    sel('pcc', 'Amas cellulaires (pcc)', ['notpresent', 'present'], 'notpresent'),
    sel('ba', 'Bactéries (ba)', ['notpresent', 'present'], 'notpresent'),
    sel('htn', 'Hypertension (htn)', ['no', 'yes'], 'no'),
    sel('dm', 'Diabète (dm)', ['no', 'yes'], 'no'),
    sel('cad', 'Coronaropathie (cad)', ['no', 'yes'], 'no'),
    sel('appet', 'Appétit (appet)', ['good', 'poor'], 'good'),
    sel('pe', 'Œdème (pe)', ['no', 'yes'], 'no'),
    sel('ane', 'Anémie (ane)', ['no', 'yes'], 'no'),
  ],
  liver: [
    num('age', 'Âge', 4, 90, 38),
    num('total_bilirubin', 'Bilirubine totale', 0.4, 75, 0.7, 0.1),
    num('direct_bilirubin', 'Bilirubine directe', 0.1, 19.7, 0.2, 0.1),
    num('alkaline_phosphotase', 'Phosphatase alcaline', 63, 2110, 140),
    num('alamine_aminotransferase', 'ALAT', 10, 2000, 22),
    num('aspartate_aminotransferase', 'ASAT', 10, 4929, 24),
    num('total_protiens', 'Protéines totales', 2.7, 9.6, 7.0, 0.1),
    num('albumin', 'Albumine', 0.9, 5.5, 4.2, 0.1),
    num('albumin_and_globulin_ratio', 'Ratio albumine / globuline', 0.3, 2.8, 1.35, 0.05),
    sel('gender', 'Sexe (gender)', ['female', 'male'], 'female'),
  ],
};

export function getEnrollForm(disease) {
  return FORMS[disease] || [];
}

export function defaultEnrollValues(disease) {
  const values = {};
  for (const field of getEnrollForm(disease)) {
    values[field.name] = field.defaultValue;
  }
  return values;
}

export function buildEnrollPayload(disease, values) {
  const payload = {};
  for (const field of getEnrollForm(disease)) {
    const raw = values[field.name];
    if (field.kind === 'number') {
      payload[field.name] = Number(raw);
    } else if (field.send === 'number') {
      payload[field.name] = Number(raw);
    } else {
      payload[field.name] = String(raw).trim().toLowerCase();
    }
  }
  return payload;
}
