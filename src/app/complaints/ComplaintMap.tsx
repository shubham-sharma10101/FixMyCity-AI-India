"use client";

import { useEffect, useRef } from "react";

type MapComplaint = {
  id: number;
  category: string;
  description: string;
  location: string;
  status: string;
  latitude: number | null;
  longitude: number | null;
};

export default function ComplaintMap({
  complaints,
}: {
  complaints: MapComplaint[];
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);

  useEffect(() => {
    let cancelled = false;

    async function drawMap() {
      if (!containerRef.current) return;

      const L = await import("leaflet");

      if (cancelled || !containerRef.current) return;

      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }

      const map = L.map(containerRef.current, {
        scrollWheelZoom: true,
      }).setView([22.9734, 78.6569], 5);

      mapRef.current = map;

      L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
          maxZoom: 19,
        }
      ).addTo(map);

      const located = complaints.filter(
        (complaint) =>
          typeof complaint.latitude === "number" &&
          typeof complaint.longitude === "number" &&
          Number.isFinite(complaint.latitude) &&
          Number.isFinite(complaint.longitude)
      );

      const markers: any[] = [];

      located.forEach((complaint) => {
        const color =
          complaint.status === "Resolved"
            ? "#16a34a"
            : complaint.status === "In Progress"
              ? "#2563eb"
              : "#ea580c";

        const marker = L.circleMarker(
          [
            complaint.latitude as number,
            complaint.longitude as number,
          ],
          {
            radius: 9,
            color,
            weight: 2,
            fillColor: color,
            fillOpacity: 0.85,
          }
        ).addTo(map);

        const popup = document.createElement("div");

        const heading = document.createElement("strong");
        heading.textContent =
          `Complaint #${complaint.id} — ${complaint.category}`;

        const location = document.createElement("p");
        location.textContent = `Location: ${complaint.location}`;

        const status = document.createElement("p");
        status.textContent = `Status: ${complaint.status}`;

        const description = document.createElement("p");
        description.textContent = complaint.description;

        popup.append(heading, location, status, description);
        marker.bindPopup(popup);

        markers.push(marker);
      });

      if (markers.length === 1) {
        const only = located[0];

        map.setView(
          [
            only.latitude as number,
            only.longitude as number,
          ],
          13
        );
      } else if (markers.length > 1) {
        const group = L.featureGroup(markers);
        map.fitBounds(group.getBounds().pad(0.15));
      }

      window.setTimeout(() => map.invalidateSize(), 100);
    }

    drawMap();

    return () => {
      cancelled = true;

      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
  }, [complaints]);

  const mappedCount = complaints.filter(
    (complaint) =>
      complaint.latitude != null &&
      complaint.longitude != null
  ).length;

  return (
    <div>
      <div
        ref={containerRef}
        className="w-full h-[420px] rounded-xl border border-gray-200 overflow-hidden"
      />

      {mappedCount === 0 && (
        <p className="text-sm text-amber-700 mt-3">
          No complaints have coordinates yet. New complaints
          will be located automatically when the locality can
          be found. Use “Locate Old Complaints” to process
          existing records.
        </p>
      )}

      <div className="flex flex-wrap gap-4 text-sm mt-3 text-gray-600">
        <span>
          <span className="inline-block w-3 h-3 rounded-full bg-orange-600 mr-2" />
          Pending
        </span>

        <span>
          <span className="inline-block w-3 h-3 rounded-full bg-blue-600 mr-2" />
          In Progress
        </span>

        <span>
          <span className="inline-block w-3 h-3 rounded-full bg-green-600 mr-2" />
          Resolved
        </span>
      </div>
    </div>
  );
}