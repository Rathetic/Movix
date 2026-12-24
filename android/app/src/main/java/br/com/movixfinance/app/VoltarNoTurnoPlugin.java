package br.com.movixfinance.app;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/*
 * Botão (ou gesto) voltar com turno aberto. Sair do app pode parar o serviço de GPS, então a página pergunta antes.
 * A interceptação só fica ligada enquanto a página avisa que há turno aberto; sem turno, o Android segue o próprio caminho.
 */
@CapacitorPlugin(name = "VoltarNoTurno")
public class VoltarNoTurnoPlugin extends Plugin {

    private boolean turnoAberto = false;

    private final OnBackPressedCallback aoVoltar = new OnBackPressedCallback(false) {
        @Override
        public void handleOnBackPressed() {
            // página sem ouvinte (recarregando, por exemplo): não prende o usuário no app
            if (hasListeners("voltar")) {
                notifyListeners("voltar", new JSObject());
            } else {
                seguirCaminhoDoAndroid();
            }
        }
    };

    @Override
    public void load() {
        getActivity().getOnBackPressedDispatcher().addCallback(getActivity(), aoVoltar);
    }

    @PluginMethod
    public void proteger(PluginCall call) {
        boolean ativo = Boolean.TRUE.equals(call.getBoolean("ativo", false));

        getActivity().runOnUiThread(() -> {
            turnoAberto = ativo;
            aoVoltar.setEnabled(ativo);
            call.resolve();
        });
    }

    @PluginMethod
    public void sair(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            call.resolve();
            seguirCaminhoDoAndroid();
        });
    }

    // O mesmo que aconteceria sem o plugin: até o Android 11 a tela é fechada; do 12 em diante o app costuma ir para segundo plano
    private void seguirCaminhoDoAndroid() {
        aoVoltar.setEnabled(false);
        getActivity().getOnBackPressedDispatcher().onBackPressed();
        aoVoltar.setEnabled(turnoAberto);
    }
}
