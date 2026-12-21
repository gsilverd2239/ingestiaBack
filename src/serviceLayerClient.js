const axios = require('axios');
const https = require('https');
const { getConfig } = require('./config');
const { logger } = require('./logger');

class ServiceLayerClient {
  constructor() {
    this.agent = new https.Agent({ rejectUnauthorized: false });
    // Multi-company isolated sessions keyed by "baseUrl|companyDb|userName"
    this.sessions = new Map();
  }

  getConfig(companyConfig = null) {
    if (companyConfig?.sapServiceLayer) {
      return companyConfig.sapServiceLayer;
    }
    return getConfig().sapServiceLayer;
  }

  getSessionKey(slConfig) {
    return `${slConfig.baseUrl}|${slConfig.companyDb}|${slConfig.userName}`;
  }

  getSessionState(slConfig) {
    const key = this.getSessionKey(slConfig);
    if (!this.sessions.has(key)) {
      this.sessions.set(key, {
        sessionCookies: null,
        sessionId: null,
        sessionExpiresAt: null,
        isLoggingIn: false
      });
    }
    return this.sessions.get(key);
  }

  async login(force = false, companyConfig = null) {
    const config = this.getConfig(companyConfig);
    const state = this.getSessionState(config);

    if (state.sessionCookies && !force && state.sessionExpiresAt && Date.now() < state.sessionExpiresAt) {
      return state.sessionCookies;
    }

    if (state.isLoggingIn) {
      while (state.isLoggingIn) {
        await new Promise(r => setTimeout(r, 200));
      }
      return state.sessionCookies;
    }

    state.isLoggingIn = true;
    try {
      logger.info('Iniciando sesión en SAP Service Layer...', { url: config.baseUrl, companyDb: config.companyDb });

      const response = await axios.post(`${config.baseUrl}/Login`, {
        CompanyDB: config.companyDb,
        UserName: config.userName,
        Password: config.password
      }, {
        httpsAgent: this.agent,
        timeout: 10000
      });

      const setCookies = response.headers['set-cookie'];
      if (!setCookies || setCookies.length === 0) {
        throw new Error('No se recibieron cookies de sesión desde SAP Service Layer');
      }

      state.sessionCookies = setCookies.join('; ');
      state.sessionId = response.data.SessionId;
      const timeoutMinutes = response.data.SessionTimeout || 30;
      state.sessionExpiresAt = Date.now() + (timeoutMinutes - 2) * 60 * 1000;

      logger.info('Sesión en SAP Service Layer establecida con éxito', {
        sessionId: state.sessionId,
        version: response.data.Version,
        companyDb: config.companyDb
      });

      return state.sessionCookies;
    } catch (err) {
      const errorMsg = err.response?.data?.error?.message?.value || err.message;
      logger.error('Error al iniciar sesión en SAP Service Layer', { error: errorMsg, companyDb: config.companyDb });
      throw new Error(`Error Service Layer Login (${config.companyDb}): ${errorMsg}`);
    } finally {
      state.isLoggingIn = false;
    }
  }

  async requestWithAuth(requestFn, companyConfig = null) {
    const config = this.getConfig(companyConfig);
    const state = this.getSessionState(config);
    try {
      const cookies = await this.login(false, companyConfig);
      return await requestFn(cookies);
    } catch (err) {
      // If 401 Unauthorized or session expired, retry once after forcing login
      if (err.response && (err.response.status === 401 || err.response.data?.error?.code === 301)) {
        logger.warn(`Sesión de Service Layer expirada (${config.companyDb}). Reintentando login...`);
        state.sessionCookies = null;
        const cookies = await this.login(true, companyConfig);
        return await requestFn(cookies);
      }
      throw err;
    }
  }

  async testConnection(companyConfig = null) {
    try {
      const config = this.getConfig(companyConfig);
      const loginRes = await axios.post(`${config.baseUrl}/Login`, {
        CompanyDB: config.companyDb,
        UserName: config.userName,
        Password: config.password
      }, {
        httpsAgent: this.agent,
        timeout: 10000
      });

      return {
        success: true,
        message: 'Conexión y autenticación a SAP Service Layer exitosa',
        sessionId: loginRes.data.SessionId,
        version: loginRes.data.Version,
        companyDb: config.companyDb
      };
    } catch (err) {
      const errorMsg = err.response?.data?.error?.message?.value || err.message;
      logger.error('Error al probar conexión Service Layer', { error: errorMsg });
      return {
        success: false,
        message: errorMsg,
        companyDb: this.getConfig(companyConfig).companyDb
      };
    }
  }

  async getObjectByTemplate(objectType, entryKey, companyConfig = null) {
    const rootConfig = getConfig();
    const config = this.getConfig(companyConfig);
    const slTemplates = companyConfig?.templates?.sl || config.templates || rootConfig.templates?.sl || [];
    const targetEmpresaId = companyConfig?.idEmpresa ?? rootConfig.ingestion?.empresaId ?? null;

    // Prefer exact match by IdEmpresa + ObjectType + GET, then fallback to global (IdEmpresa == null)
    let template = null;
    if (targetEmpresaId !== null && targetEmpresaId !== undefined) {
      template = slTemplates.find(t =>
        String(t.ObjectType || '').trim() === String(objectType).trim() &&
        String(t.MetodoHttpt || '').toUpperCase() === 'GET' &&
        Number(t.IdEmpresa) === Number(targetEmpresaId)
      );
    }
    if (!template) {
      template = slTemplates.find(t =>
        String(t.ObjectType || '').trim() === String(objectType).trim() &&
        String(t.MetodoHttpt || '').toUpperCase() === 'GET' &&
        (t.IdEmpresa === null || t.IdEmpresa === undefined)
      );
    }
    if (!template && (targetEmpresaId === null || targetEmpresaId === undefined)) {
      template = slTemplates.find(t =>
        String(t.ObjectType || '').trim() === String(objectType).trim() &&
        String(t.MetodoHttpt || '').toUpperCase() === 'GET'
      );
    }

    if (!template || !template.EndPoint) {
      throw new Error(`No existe template TEMPLATESLSAP configurado para ObjectType='${objectType}' (IdEmpresa=${targetEmpresaId}, CompanyDB=${config.companyDb}).`);
    }

    const endpointPattern = template.EndPoint;

    const cleanKey = String(entryKey || '').trim();
    const safeKey = encodeURIComponent(cleanKey.replace(/'/g, "''"));
    let path = endpointPattern
      .replace(/\{(EntryKey|CardCode|ItemCode|Code|ListNum|Number|ItmsGrpCod|GroupCode|DocNum|AbsEntry|Key|Id|DocEntry|AgentCode|AgentName)\}/gi, safeKey)
      .replace(/\(['"]?(EntryKey|CardCode|ItemCode|Code|ListNum|Number|ItmsGrpCod|GroupCode|DocNum|AbsEntry|Key|Id|DocEntry|AgentCode|AgentName)['"]?\)/gi, `('${safeKey}')`)
      .replace(/['"](EntryKey|CardCode|ItemCode|Code|ListNum|Number|ItmsGrpCod|GroupCode|DocNum|AbsEntry|Key|Id|DocEntry|AgentCode|AgentName)['"]/gi, `'${safeKey}'`)
      .replace(/\/(EntryKey|CardCode|ItemCode|Code|ListNum|Number|ItmsGrpCod|GroupCode|DocNum|AbsEntry|Key|Id|DocEntry|AgentCode|AgentName)$/gi, `/${safeKey}`)
      .replace(/\{[a-zA-Z0-9_-]+\}/g, safeKey);

    const url = `${config.baseUrl}${path.startsWith('/') ? '' : '/'}${path}`;

    logger.debug(`Consultando Service Layer (${config.companyDb}, Empresa ${targetEmpresaId}) para ObjectType='${objectType}' (${path})...`);

    return await this.requestWithAuth(async (cookies) => {
      try {
        const response = await axios.get(url, {
          httpsAgent: this.agent,
          headers: { Cookie: cookies },
          timeout: 15000
        });
        return response.data;
      } catch (err) {
        // Smart fallback: If Service Layer returned 400 (Bad Request - Error in query syntax),
        // and url has single quotes around a numeric key, retry without quotes (e.g. /PriceLists('17') -> /PriceLists(17))
        const isSyntaxError = err.response && err.response.status === 400 && 
          (err.response.data?.error?.code === 203 || /syntax/i.test(err.response.data?.error?.message?.value || ''));

        if (isSyntaxError && /\('\d+'\)/.test(url)) {
          const unquotedUrl = url.replace(/\('(\d+)'\)/, '($1)');
          logger.warn(`Service Layer rechazó comillas en clave numérica (Error 203). Reintentando sin comillas: ${unquotedUrl}`);
          const retryRes = await axios.get(unquotedUrl, {
            httpsAgent: this.agent,
            headers: { Cookie: cookies },
            timeout: 15000
          });
          return retryRes.data;
        }
        throw err;
      }
    }, companyConfig);
  }

  async getBusinessPartner(cardCode) {
    return await this.getObjectByTemplate('2', cardCode);
  }

  async getItem(itemCode) {
    const config = this.getConfig();
    const safeItemCode = encodeURIComponent(itemCode.replace(/'/g, "''"));
    const url = `${config.baseUrl}/Items('${safeItemCode}')`;

    logger.debug(`Consultando Service Layer Items('${itemCode}')...`);

    return await this.requestWithAuth(async (cookies) => {
      const response = await axios.get(url, {
        httpsAgent: this.agent,
        headers: { Cookie: cookies },
        timeout: 15000
      });
      return response.data;
    });
  }
}

module.exports = new ServiceLayerClient();
