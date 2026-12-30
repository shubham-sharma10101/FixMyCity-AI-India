
import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import { v2 as cloudinary } from "cloudinary";
import { createHmac, timingSafeEqual } from "crypto";
import { GoogleGenAI } from "@google/genai";
import { PrismaClient } from "../src/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL!,
});

const prisma = new PrismaClient({ adapter });
const app = express();

const PORT = Number(process.env.PORT) || 5000;
const isProduction = process.env.NODE_ENV === "production";
const frontendUrl = process.env.FRONTEND_URL?.replace(/\/$/, "");
const SESSION_DURATION = 8 * 60 * 60 * 1000;

const ADMIN_USERNAME = process.env.ADMIN_USERNAME;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const SESSION_SECRET = process.env.ADMIN_SESSION_SECRET;

const allowedOrigins = new Set(
  [frontendUrl, "http://localhost:3000", "http://127.0.0.1:3000"]
    .filter((value): value is string => Boolean(value))
);

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.has(origin)) {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  credentials: true,
}));

app.use(express.json());

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const allowed = ["image/jpeg", "image/png", "image/webp"];

    if (allowed.includes(file.mimetype)) {
      callback(null, true);
    } else {
      callback(new Error("Only JPG, PNG and WEBP images are allowed."));
    }
  },
});

function uploadToCloudinary(buffer: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: "fixmycity/complaints" },
      (error, result) => {
        if (error || !result) {
          reject(error || new Error("Cloudinary upload failed"));
          return;
        }
        resolve(result.secure_url);
      }
    );
    stream.end(buffer);
  });
}

function createSession(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      username,
      expiresAt: Date.now() + SESSION_DURATION,
    })
  ).toString("base64url");

  const signature = createHmac("sha256", SESSION_SECRET!)
    .update(payload)
    .digest("base64url");

  return `${payload}.${signature}`;
}

function verifySession(token: string): boolean {
  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const [payload, signature] = parts;

    const expected = createHmac("sha256", SESSION_SECRET!)
      .update(payload)
      .digest();

    const received = Buffer.from(signature, "base64url");

    if (
      received.length !== expected.length ||
      !timingSafeEqual(received, expected)
    ) {
      return false;
    }

    const session = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8")
    );

    return (
      session.username === ADMIN_USERNAME &&
      typeof session.expiresAt === "number" &&
      session.expiresAt > Date.now()
    );
  } catch {
    return false;
  }
}

function getCookie(req: express.Request, name: string) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return undefined;

  const cookie = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));

  return cookie
    ? decodeURIComponent(cookie.substring(name.length + 1))
    : undefined;
}

function requireAdmin(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) {
  const token = getCookie(req, "fixmycity_admin");

  if (!token || !verifySession(token)) {
    return res.status(401).json({
      message: "Admin login required.",
    });
  }

  next();
}

app.get("/", (req, res) => {
  res.send("FixMyCity AI Backend Running");
});

// GEMINI RETRY HELPER
async function generateGeminiContent(
  ai: GoogleGenAI,
  prompt: string
) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
      });
    } catch (error) {
      const status = (error as { status?: number }).status;
      const temporaryErrors = [429, 500, 502, 503, 504];

      if (!temporaryErrors.includes(status ?? 0) || attempt === 3) {
        throw error;
      }

      console.log(
        `Gemini temporary error ${status}. Retry ${attempt}/2...`
      );

      await new Promise(resolve =>
        setTimeout(resolve, attempt * 2000)
      );
    }
  }

  throw new Error("Gemini request failed after retries.");
}

// ADMIN LOGIN
app.post("/api/admin/login", (req, res) => {
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD || !SESSION_SECRET) {
    return res.status(500).json({
      message: "Admin login is not configured.",
    });
  }

  const { username, password } = req.body;

  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    username !== ADMIN_USERNAME ||
    password !== ADMIN_PASSWORD
  ) {
    return res.status(401).json({
      message: "Invalid username or password.",
    });
  }

  const token = createSession(username);

  res.cookie("fixmycity_admin", token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    maxAge: SESSION_DURATION,
    path: "/",
  });

  return res.json({ message: "Login successful.", username });
});

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json({ authenticated: true });
});

app.post("/api/admin/logout", (req, res) => {
  res.clearCookie("fixmycity_admin", {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? "none" : "lax",
    path: "/",
  });

  res.json({ message: "Logged out successfully." });
});

// LOCATION GEOCODING
const geocodeCache = new Map<
  string,
  { latitude: number; longitude: number } | null
>();

let geocodeQueue: Promise<void> = Promise.resolve();
let lastGeocodeRequestAt = 0;

function geocodeLocation(
  location: string
): Promise<{ latitude: number; longitude: number } | null> {
  const key = location.trim().toLowerCase();

  if (geocodeCache.has(key)) {
    return Promise.resolve(geocodeCache.get(key) ?? null);
  }

  const task = geocodeQueue.then(async () => {
    const waitMs = Math.max(
      0,
      1100 - (Date.now() - lastGeocodeRequestAt)
    );

    if (waitMs > 0) {
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }

    lastGeocodeRequestAt = Date.now();

    try {
      const url = new URL(
        "https://nominatim.openstreetmap.org/search"
      );

      url.searchParams.set("format", "jsonv2");
      url.searchParams.set("limit", "1");

      const cleanedLocation = location
        .replace(/,/g, ", ")
        .replace(/\s+/g, " ")
        .trim();

      let normalizedLocation = cleanedLocation
        .replace(/\bgujrat\b/gi, "Gujarat");

      if (
        /\bsurat\b/i.test(normalizedLocation) &&
        /\bgujarat\b/i.test(normalizedLocation)
      ) {
        normalizedLocation = "Surat, Gujarat";
      }

      const searchQuery = `${normalizedLocation}, India`;
      url.searchParams.set("q", searchQuery);

      console.log("Original location:", location);
      console.log("Normalized location:", searchQuery);

      const response = await fetch(url, {
        headers: {
          "User-Agent":
            "FixMyCityAI/1.0 (civic complaint mapping prototype)",
          "Accept": "application/json",
        },
        signal: AbortSignal.timeout(10000),
      });

      console.log("Geocoding response status:", response.status);

      if (!response.ok) {
        throw new Error(
          `Geocoding service returned ${response.status}`
        );
      }

      const results = await response.json() as Array<{
        lat: string;
        lon: string;
      }>;

      const first = results[0];

      if (!first) {
        console.log("Location not found:", searchQuery);
        geocodeCache.set(key, null);
        return null;
      }

      const latitude = Number(first.lat);
      const longitude = Number(first.lon);

      if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude)
      ) {
        geocodeCache.set(key, null);
        return null;
      }

      const coordinates = { latitude, longitude };
      geocodeCache.set(key, coordinates);

      console.log("Location found:", coordinates);

      return coordinates;
    } catch (error) {
      console.error("Location geocoding failed:", error);
      return null;
    }
  });

  geocodeQueue = task.then(
    () => undefined,
    () => undefined
  );

  return task;
}

// PUBLIC COMPLAINT SUBMISSION
app.post(
  "/api/complaints",
  upload.single("photo"),
  async (req, res) => {
    try {
      const { category, description, location } = req.body;

      if (
        !category?.trim() ||
        !description?.trim() ||
        !location?.trim()
      ) {
        return res.status(400).json({
          message: "Please fill all required fields.",
        });
      }

      const coordinates = await geocodeLocation(location.trim());

      let complaint = await prisma.complaint.create({
        data: {
          category: category.trim(),
          description: description.trim(),
          location: location.trim(),
          latitude: coordinates?.latitude ?? null,
          longitude: coordinates?.longitude ?? null,
          photo: null,
        },
      });

      let photoUploadError = "";

      if (req.file) {
        try {
          if (
            !process.env.CLOUDINARY_CLOUD_NAME ||
            !process.env.CLOUDINARY_API_KEY ||
            !process.env.CLOUDINARY_API_SECRET
          ) {
            throw new Error("Cloudinary credentials are missing.");
          }

          const photoUrl = await uploadToCloudinary(req.file.buffer);

          complaint = await prisma.complaint.update({
            where: { id: complaint.id },
            data: { photo: photoUrl },
          });
        } catch (error) {
          photoUploadError =
            error instanceof Error
              ? error.message
              : "Photo upload failed";

          console.error("Photo upload error:", error);
        }
      }

      return res.status(201).json({
        message: "Complaint submitted successfully",
        complaint,
        photoUploadError,
      });
    } catch (error) {
      console.error("Complaint save error:", error);

      return res.status(500).json({
        message: "Complaint submission failed",
      });
    }
  }
);

// PUBLIC COMPLAINT TRACKING
app.get("/api/track/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "Please enter a valid complaint ID.",
      });
    }

    const complaint = await prisma.complaint.findUnique({
      where: { id },
      select: {
        id: true,
        category: true,
        description: true,
        location: true,
        status: true,
        priority: true,
        createdAt: true,
      },
    });

    if (!complaint) {
      return res.status(404).json({
        message: "No complaint found with this ID.",
      });
    }

    return res.json({
      message: "Complaint found successfully.",
      complaint,
    });
  } catch (error) {
    console.error("Tracking error:", error);

    return res.status(500).json({
      message: "Unable to track complaint right now.",
    });
  }
});

// ADMIN-ONLY COMPLAINT LIST
app.get("/api/complaints", requireAdmin, async (req, res) => {
  try {
    const complaints = await prisma.complaint.findMany({
      orderBy: { createdAt: "desc" },
    });

    res.json(complaints);
  } catch (error) {
    console.error("GET complaints error:", error);

    res.status(500).json({
      message: "Failed to fetch complaints",
    });
  }
});

// ADMIN: GEOCODE OLDER COMPLAINTS
app.post(
  "/api/complaints/geocode-missing",
  requireAdmin,
  async (req, res) => {
    try {
      const missing = await prisma.complaint.findMany({
        where: {
          OR: [
            { latitude: null },
            { longitude: null },
          ],
        },
        orderBy: { createdAt: "asc" },
      });

      let located = 0;
      let notFound = 0;

      for (const complaint of missing) {
        const coordinates = await geocodeLocation(
          complaint.location
        );

        if (!coordinates) {
          notFound++;
          continue;
        }

        await prisma.complaint.update({
          where: { id: complaint.id },
          data: {
            latitude: coordinates.latitude,
            longitude: coordinates.longitude,
          },
        });

        located++;
      }

      return res.json({
        message: "Location processing completed.",
        checked: missing.length,
        located,
        notFound,
      });
    } catch (error) {
      console.error(
        "Geocoding older complaints failed:",
        error
      );

      return res.status(500).json({
        message: "Unable to process older complaint locations.",
      });
    }
  }
);

// ADMIN STATUS UPDATE
app.patch("/api/complaints/:id", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { status } = req.body;

    if (!Number.isSafeInteger(id) || id <= 0) {
      return res.status(400).json({
        message: "Invalid complaint ID",
      });
    }

    if (
      !["Pending", "In Progress", "Resolved"].includes(status)
    ) {
      return res.status(400).json({
        message: "Invalid status",
      });
    }

    const complaint = await prisma.complaint.update({
      where: { id },
      data: { status },
    });

    res.json(complaint);
  } catch (error) {
    console.error("Status update error:", error);

    res.status(500).json({
      message: "Status update failed",
    });
  }
});

// ADMIN AI ANALYSIS - GEMINI
app.post(
  "/api/complaints/:id/analyze",
  requireAdmin,
  async (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isSafeInteger(id) || id <= 0) {
        return res.status(400).json({
          message: "Invalid complaint ID",
        });
      }

      const complaint = await prisma.complaint.findUnique({
        where: { id },
      });

      if (!complaint) {
        return res.status(404).json({
          message: "Complaint not found",
        });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          message: "Gemini API key is not configured.",
        });
      }

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
      });

      const prompt = `
You are an AI assistant for FixMyCity, a civic complaint management system.

Analyze the following citizen complaint.

Category: ${complaint.category}
Description: ${complaint.description}
Location: ${complaint.location}

Return ONLY valid JSON in this format:
{
  "suggestedCategory": "Road Problems",
  "priority": "Medium",
  "summary": "A short summary of the complaint."
}

Allowed categories:
- Garbage Issues
- Water Problems
- Road Problems
- Streetlight Issues
- Other

Allowed priorities:
- High
- Medium
- Low

Rules:
1. Select the category that best matches the actual complaint.
2. High priority means serious public safety risks or major civic problems.
3. Medium priority means a normal civic issue requiring attention.
4. Low priority means a minor issue.
5. Do not invent facts.
6. Summary must be short and clear.
7. Return JSON only.
`;

      const result = await generateGeminiContent(ai, prompt);
      const responseText = result.text?.trim();

      if (!responseText) {
        throw new Error("Gemini returned an empty response.");
      }

      const cleanedText = responseText
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/, "")
        .replace(/\s*```$/, "")
        .trim();

      const analysis = JSON.parse(cleanedText);

      const allowedCategories = [
        "Garbage Issues",
        "Water Problems",
        "Road Problems",
        "Streetlight Issues",
        "Other",
      ];

      const allowedPriorities = ["High", "Medium", "Low"];

      if (
        !allowedCategories.includes(analysis.suggestedCategory) ||
        !allowedPriorities.includes(analysis.priority) ||
        typeof analysis.summary !== "string" ||
        !analysis.summary.trim()
      ) {
        throw new Error("Invalid Gemini response format.");
      }

      const updated = await prisma.complaint.update({
        where: { id },
        data: {
          priority: analysis.priority,
        },
      });

      return res.json({
        suggestedCategory: analysis.suggestedCategory,
        priority: updated.priority,
        summary: analysis.summary.trim(),
        method: "Gemini AI Analysis",
      });
    } catch (error) {
      console.error("Gemini analysis error:", error);

      return res.status(500).json({
        message: "AI analysis failed. Please try again later.",
      });
    }
  }
);

// ERROR HANDLER
app.use((
  error: unknown,
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
) => {
  console.error("Request error:", error);

  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "Photo must be smaller than 5 MB."
          : error.message,
    });
  }

  if (error instanceof Error) {
    return res.status(400).json({
      message: error.message,
    });
  }

  res.status(500).json({
    message: "Unexpected server error",
  });
});

if (!ADMIN_USERNAME || !ADMIN_PASSWORD || !SESSION_SECRET) {
  console.error("Missing admin environment variables in .env");
  process.exit(1);
}

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend running on port ${PORT}`);
});
