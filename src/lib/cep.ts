import { somenteDigitos } from "@/lib/documento";

/** Máscara de CEP no formato 00000-000. */
export function maskCep(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 8);
  if (d.length <= 5) return d;
  return `${d.slice(0, 5)}-${d.slice(5)}`;
}

export type ViaCepResult = {
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
};

/** Busca endereço na API gratuita ViaCEP. Retorna null se não encontrar. */
export async function buscarCep(cep: string): Promise<ViaCepResult | null> {
  const d = somenteDigitos(cep);
  if (d.length !== 8) return null;

  try {
    const res = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    if (!res.ok) return null;
    const data = await res.json();
    if (data.erro) return null;
    return {
      logradouro: data.logradouro ?? "",
      bairro: data.bairro ?? "",
      cidade: data.localidade ?? "",
      uf: data.uf ?? "",
    };
  } catch {
    return null;
  }
}

export type CnpjResult = {
  razao_social: string;
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
  email: string;
  telefone: string;
};

/** Busca dados de empresa por CNPJ na BrasilAPI. Retorna null se não encontrar. */
export async function buscarCnpj(cnpj: string): Promise<CnpjResult | null> {
  const d = somenteDigitos(cnpj);
  if (d.length !== 14) return null;

  try {
    const res = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${d}`);
    if (!res.ok) return null;
    const data = await res.json();
    return {
      razao_social: data.razao_social ?? "",
      cep: data.cep ?? "",
      logradouro: data.logradouro ?? "",
      numero: data.numero ?? "",
      complemento: data.complemento ?? "",
      bairro: data.bairro ?? "",
      cidade: data.municipio ?? "",
      uf: data.uf ?? "",
      email: data.email ?? "",
      telefone: data.telefone_telefone ?? data.telefone ?? "",
    };
  } catch {
    return null;
  }
}
