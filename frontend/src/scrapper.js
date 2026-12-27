import 'dotenv/config';
import axios from 'axios';

const FLASK_URL = (process.env.FLASK_URL || (process.env.VERCEL ? '' : 'http://127.0.0.1:5000')).replace(/\/+$/, '');

// Consulta Flask y valida que haya datos
const fromFlask = async (searchName) => {
    const response = await axios.get(
        `${FLASK_URL}/search?name=${encodeURIComponent(searchName)}`,
        { timeout: 5000 }
    );
    return response.data;
};

export const getLeidsa = async () => {
    return fromFlask('leidsa');
};

export const getNacional = async () => {
    return fromFlask('nacional');
};

export const getLoteka = async () => {
    return fromFlask('loteka');
};

export const getLaSuerte = async () => {
    return fromFlask('la suerte');
};
