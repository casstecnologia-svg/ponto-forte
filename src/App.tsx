import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { ProvedorSessao, useSessao } from './lib/sessao'
import { Carregando } from './componentes/ui'
import Entrar from './paginas/Entrar'
import Totem from './paginas/Totem'
import Aparelhos from './paginas/gestao/Aparelhos'
import Substitutos from './paginas/gestao/Substitutos'
import Plataforma from './paginas/Plataforma'
import Avisos from './paginas/Avisos'
import LayoutServidor from './paginas/ponto/LayoutServidor'
import BaterPonto from './paginas/ponto/BaterPonto'
import Historico from './paginas/ponto/Historico'
import Comprovante from './paginas/ponto/Comprovante'
import Ajuste from './paginas/ponto/Ajuste'
import LayoutGestao from './paginas/gestao/LayoutGestao'
import Painel from './paginas/gestao/Painel'
import Agora from './paginas/gestao/Agora'
import Alertas from './paginas/gestao/Alertas'
import { Ajustes, Validacoes } from './paginas/gestao/Pendencias'
import Servidores from './paginas/gestao/Servidores'
import Estrutura from './paginas/gestao/Estrutura'
import ArquivosFiscais from './paginas/gestao/ArquivosFiscais'
import { Acessos, Afastamentos, Auditoria, Conformidade, Espelhos, Fechamento } from './paginas/gestao/RH'

function Protegido({ children }: { children: React.ReactNode }) {
  const { sessao, carregando } = useSessao()
  if (carregando) return <Carregando />
  if (!sessao) return <Navigate to="/entrar" replace />
  return <>{children}</>
}

function Inicio() {
  const { servidor, ehGestao, ehAdminPlataforma, carregando } = useSessao()
  if (carregando) return <Carregando />
  return <Navigate to={servidor ? '/ponto' : ehGestao ? '/gestao' : ehAdminPlataforma ? '/plataforma' : '/sem-acesso'} replace />
}

function SemAcesso() {
  const { sair } = useSessao()
  return (
    <div className="mx-auto max-w-md p-8 text-center">
      <h1 className="text-xl font-bold">Conta sem vínculo</h1>
      <p className="mt-2 text-slate-600">Sua conta ainda não está ligada a uma prefeitura. Procure o RH.</p>
      <button onClick={sair} className="mt-4 font-semibold text-marca-700">Sair</button>
    </div>
  )
}

export default function App() {
  return (
    <ProvedorSessao>
      <BrowserRouter>
        <Routes>
          <Route path="/entrar" element={<Entrar />} />
          <Route path="/totem" element={<Totem />} />
          <Route path="/plataforma" element={<Protegido><Plataforma /></Protegido>} />
          <Route path="/" element={<Protegido><Inicio /></Protegido>} />
          <Route path="/sem-acesso" element={<Protegido><SemAcesso /></Protegido>} />
          <Route path="/ponto" element={<Protegido><LayoutServidor /></Protegido>}>
            <Route index element={<BaterPonto />} />
            <Route path="historico" element={<Historico />} />
            <Route path="ajuste" element={<Ajuste />} />
            <Route path="avisos" element={<Avisos />} />
            <Route path="comprovante/:id" element={<Comprovante />} />
          </Route>
          <Route path="/gestao" element={<Protegido><LayoutGestao /></Protegido>}>
            <Route index element={<Painel />} />
            <Route path="agora" element={<Agora />} />
            <Route path="alertas" element={<Alertas />} />
            <Route path="validacoes" element={<Validacoes />} />
            <Route path="validacoes/:id" element={<Validacoes />} />
            <Route path="ajustes" element={<Ajustes />} />
            <Route path="espelhos" element={<Espelhos />} />
            <Route path="servidores" element={<Servidores />} />
            <Route path="afastamentos" element={<Afastamentos />} />
            <Route path="estrutura" element={<Estrutura />} />
            <Route path="aparelhos" element={<Aparelhos />} />
            <Route path="substitutos" element={<Substitutos />} />
            <Route path="fechamento" element={<Fechamento />} />
            <Route path="acessos" element={<Acessos />} />
            <Route path="auditoria" element={<Auditoria />} />
            <Route path="conformidade" element={<Conformidade />} />
            <Route path="arquivos-fiscais" element={<ArquivosFiscais />} />
            <Route path="avisos" element={<Avisos />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ProvedorSessao>
  )
}
