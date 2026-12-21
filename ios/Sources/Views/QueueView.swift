import SwiftUI

struct QueueView: View {
    @EnvironmentObject private var player: Player
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                if let current = player.current {
                    Section("Sonando") {
                        TrackRow(track: current, isCurrent: true, isPlaying: player.isPlaying)
                    }
                }
                Section("A continuación") {
                    if player.upcoming.isEmpty {
                        Text("No hay más canciones en la cola.").foregroundStyle(Theme.secondaryText)
                    } else {
                        ForEach(Array(player.upcoming.enumerated()), id: \.offset) { _, track in
                            TrackRow(track: track)
                        }
                        .onDelete { player.removeUpcoming(at: $0) }
                        .onMove { player.moveUpcoming(from: $0, to: $1) }
                    }
                }
            }
            .navigationTitle("Cola")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { EditButton() }
                ToolbarItem(placement: .confirmationAction) { Button("Listo") { dismiss() } }
            }
        }
    }
}
