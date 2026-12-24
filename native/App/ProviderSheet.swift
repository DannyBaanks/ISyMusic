import ISyMusicCore
import SwiftUI

/// Alta y edición de un modelo. Es una pantalla nativa a propósito: la clave se escribe aquí y va al
/// llavero sin pasar por la página.
struct ProviderSheet: View {
    let original: ModelProfile?
    let client: ModelClient
    let done: (ModelProfile?) -> Void

    @State private var preset = "custom"
    @State private var name = ""
    @State private var address = ""
    @State private var key = ""
    @State private var model = ""
    @State private var found: [String] = []
    @State private var problem = ""
    @State private var busy = false

    var body: some View {
        NavigationStack {
            Form {
                if original == nil {
                    Section {
                        Picker("Proveedor", selection: $preset) {
                            Text("Otro (pega su URL)").tag("custom")
                            ForEach(ProviderPreset.all) { Text($0.name).tag($0.id) }
                        }
                    }
                }
                Section {
                    TextField("Nombre", text: $name)
                    TextField("https://api.ejemplo.com/v1", text: $address)
                        .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField(original == nil ? hint : "Déjala vacía para no cambiarla", text: $key)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                } footer: {
                    Text("Sirve cualquier servidor compatible con OpenAI. La clave se guarda en el llavero de este iPhone y solo se manda a esa dirección.")
                }
                Section("Modelo") {
                    TextField("Nombre del modelo", text: $model).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button(busy ? "Buscando…" : "Ver los que ofrece") { Task { await look() } }.disabled(busy || address.isEmpty)
                    if !found.isEmpty {
                        Picker("Disponibles", selection: $model) {
                            if !found.contains(model) { Text(model.isEmpty ? "Elige uno" : model).tag(model) }
                            ForEach(found, id: \.self) { Text($0).tag($0) }
                        }.pickerStyle(.navigationLink)
                    }
                }
                if !problem.isEmpty { Section { Text(problem).foregroundStyle(.red) } }
            }
            .navigationTitle(original == nil ? "Agregar modelo" : "Editar modelo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { done(nil) } }
                ToolbarItem(placement: .confirmationAction) { Button("Guardar") { save() }.disabled(address.isEmpty || model.isEmpty || busy) }
            }
        }
        .tint(Color(red: 0.88, green: 0.48, blue: 0.31))
        .preferredColorScheme(.dark)
        .onAppear {
            guard let original else { return }
            name = original.name; address = original.baseURL; model = original.model
        }
        .onChange(of: preset) { id in
            let chosen = ProviderPreset.all.first { $0.id == id }
            name = chosen?.name ?? ""; address = chosen?.baseURL ?? ""; model = ""; found = []; problem = ""
        }
    }

    private var hint: String { ProviderPreset.all.first { $0.id == preset }?.keyHint ?? "Clave (si la pide)" }

    /// Con otra dirección no se reutiliza la clave guardada: hay que escribirla de nuevo.
    private func draft() throws -> (ModelProfile, String?) {
        let base = try ProviderAddress.normalize(address)
        var profile = original ?? ModelProfile(name: "", baseURL: base)
        let moved = original.map { URL(string: $0.baseURL)?.host != URL(string: base)?.host } ?? false
        if moved, key.isEmpty { throw BridgeError("Cambiaste la dirección: escribe la clave otra vez.") }
        profile.baseURL = base
        profile.model = model.trimmingCharacters(in: .whitespaces)
        let title = name.trimmingCharacters(in: .whitespaces)
        profile.name = String((title.isEmpty ? profile.host : title).prefix(40))
        let typed = key.trimmingCharacters(in: .whitespacesAndNewlines)
        return (profile, typed.isEmpty ? nil : typed)
    }

    private func explain(_ error: Error) -> String { (error as? BridgeError)?.message ?? error.localizedDescription }

    private func look() async {
        problem = ""
        busy = true
        defer { busy = false }
        do {
            let (profile, typed) = try draft()
            found = try await client.models(profile, key: typed)
            if found.isEmpty { problem = "Este servidor no publica su lista. Escribe el nombre del modelo." }
        } catch { problem = explain(error) }
    }

    private func save() {
        do {
            let (profile, typed) = try draft()
            if let typed, !KeyVault.save(typed, for: profile.id) { throw BridgeError("El iPhone no dejó guardar la clave en el llavero.") }
            ProfileStore.save(profile)
            done(profile)
        } catch { problem = explain(error) }
    }
}
